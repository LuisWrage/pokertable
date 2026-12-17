"""Local SQLite migration contracts. No live database, keys or provider calls."""
from pathlib import Path
import sqlite3
import unittest

ROOT = Path(__file__).resolve().parents[2] / "migrations"


def migrate(db, scope, limit=None):
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("CREATE TABLE IF NOT EXISTS applied(name TEXT PRIMARY KEY)")
    for file in sorted((ROOT / scope).glob("*.sql"))[:limit]:
        if not db.execute("SELECT 1 FROM applied WHERE name=?", (file.name,)).fetchone():
            db.executescript("BEGIN;\n" + file.read_text(encoding="utf-8"))
            db.execute("INSERT INTO applied VALUES (?)", (file.name,))
            db.commit()


class Schema(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(self.db.close)
        migrate(self.db, "global")
        self.run_sql = self.db.execute
        self.db.executescript("""
          INSERT INTO players VALUES ('A','human','g','Anna','anna',0,NULL),('B','human','b','Ben','ben',0,NULL),
            ('C','ai',NULL,'Computer','computer',0,NULL);
          INSERT INTO table_instances VALUES ('t','ABC','ranked','basalt',6,0,NULL);
          INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb)
          VALUES ('a','t','A',2,'playing',0,4000,10),('b','t','B',4,'playing',0,1000,10);
          INSERT INTO seasons VALUES ('s',0,2592000000,NULL);
        """)

    def rejected(self, sql):
        with self.assertRaises(sqlite3.IntegrityError):
            self.run_sql(sql)

    def test_upgrade(self):
        db = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(db.close)
        migrate(db, "global", 1)
        db.execute("INSERT INTO players VALUES ('A','human','g','Name','name',0,NULL)")
        migrate(db, "global")
        migrate(db, "global")
        self.assertEqual(db.execute("SELECT display_name FROM players").fetchone(), ("Name",))
        self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_seats(self):
        prefix = "INSERT INTO visits(id,instance_id,player_id,seat,status,joined_ms,start_chips,entry_bb) VALUES "
        self.run_sql("INSERT INTO players VALUES ('D','human','d','Dana','dana',0,NULL)")
        for player, seat in [('D', 2), ('A', 1), ('C', 0), ('D', 6), ('unknown', 0)]:
            self.rejected(prefix + f"('other','t','{player}',{seat},'playing',0,1000,10)")
        self.rejected("INSERT INTO accounts VALUES ('C','human',0)")
        self.rejected("INSERT INTO reserved_names VALUES ('anna','A',0,1)")
        self.rejected("INSERT INTO seasons VALUES ('overlap',1,2592000001,NULL)")

    def test_interrupted_projection_and_duplicate_delivery(self):
        room = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(room.close)
        migrate(room, "room")
        enqueue = "INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms) VALUES ('event','t','h',1,1,'{}',0,0,0,NULL)"
        room.execute(enqueue)
        with self.assertRaises(sqlite3.IntegrityError):
            room.execute(enqueue)
        hand = "INSERT INTO hands(event_id,instance_id,hand_id,pool,seq,bb,started_ms,settled_ms,digest) VALUES ('event','t','h','ranked',1,10,5,10,'digest')"
        self.run_sql("BEGIN")
        self.run_sql(hand)
        self.run_sql("ROLLBACK")
        self.db.executescript("BEGIN;" + hand + """;
          INSERT INTO results VALUES ('event','t','A','a',4000,4000,3000,3000,1),
            ('event','t','B','b',1000,1000,0,2000,1);
          INSERT INTO awards VALUES ('event',0,'B',2000);
          UPDATE visits SET exited_ms=20,status='closed',end_chips=2000 WHERE id='b';
          COMMIT;
        """)
        self.rejected(hand)  # Lost ACK after COMMIT. Verify digest, then acknowledge.
        room.execute("UPDATE settlement_outbox SET delivered_ms=15 WHERE event_id='event'")
        self.assertEqual(self.run_sql("SELECT SUM(net_chips),SUM(won) FROM hand_stats").fetchone(), (0, 1))
        self.assertEqual(self.run_sql("SELECT net_microbb,profitable FROM lifetime_stats WHERE player_id='B'").fetchone(),
                         (100000000, 1))
        self.assertEqual(self.run_sql("SELECT sum(hands) FROM season_stats").fetchone(), (2,))
        self.run_sql("INSERT INTO rating_blocks VALUES ('block','B','s','ranked','v1',1200000,32,NULL,NULL)")
        self.run_sql("INSERT INTO block_members VALUES ('block','B','ranked','event',1,1200000,1200000)")
        self.rejected("INSERT INTO block_members VALUES ('block','B','ranked','event',2,1200000,1200000)")
        self.run_sql("INSERT INTO rating_history VALUES ('d','B','s','ranked','decay',NULL,8,1408000,1400000,10)")
        self.rejected("INSERT INTO rating_history VALUES ('d2','B','s','ranked','decay',NULL,8,1408000,1400000,11)")

    def test_room_settlement_and_outbox_commit_together(self):
        room = sqlite3.connect(":memory:", isolation_level=None)
        self.addCleanup(room.close)
        migrate(room, "room")
        settle = "INSERT INTO room_settlements(instance_id,hand_id,seq,event_id,digest,settled_ms,stacks) VALUES ('t','h{0}',{0},'t:h{0}','{1}',5,'{{}}')"
        enqueue = "INSERT INTO settlement_outbox(event_id,instance_id,hand_id,seq,schema_version,payload,created_ms,attempts,retry_ms,delivered_ms) VALUES ('t:h{0}','t','h{0}',{0},1,'{{}}',0,0,0,NULL)"
        room.executescript("BEGIN;" + settle.format(1, "a" * 64) + ";" + enqueue.format(1) + ";COMMIT;")
        with self.assertRaises(sqlite3.IntegrityError):  # enqueue fails -> settlement must roll back too
            room.executescript("BEGIN;" + settle.format(2, "b" * 64) + ";" + enqueue.format(1) + ";")
        room.execute("ROLLBACK")
        self.assertEqual(room.execute("SELECT count(*) FROM room_settlements").fetchone(), (1,))
        with self.assertRaises(sqlite3.IntegrityError):
            room.execute(settle.format(3, "short"))
        room.execute("INSERT INTO outbox_halts VALUES ('t','t:h1','review',NULL,0)")
        with self.assertRaises(sqlite3.IntegrityError):
            room.execute("INSERT INTO outbox_halts VALUES ('t','t:h1','gap',NULL,1)")

    def test_purchase_and_temporary_rights(self):
        self.db.executescript("""
          INSERT INTO accounts VALUES ('A','human',0);
          INSERT INTO catalog_versions VALUES (1,0);
          INSERT INTO items VALUES ('tea','emote'),('fan','emote'),('koi','emote');
          INSERT INTO listings SELECT 1,id,id,'standard',NULL,0,1,1 FROM items;
          INSERT INTO daily_rotation VALUES (0,1,1,'tea'),(0,2,1,'fan'),(0,3,1,'koi');
          INSERT INTO products VALUES (1,'sku','tea','permanent',30,'EUR');
          INSERT INTO orders VALUES ('o','A','key',30,'EUR',0,'paid');
          INSERT INTO order_lines VALUES ('l','o',1,'sku',30);
          INSERT INTO attempts VALUES ('a','o','paypal','m','ref','key','captured',0);
          INSERT INTO provider_events VALUES ('paypal','m','evt','capture','ref','hash',1,2,'applied');
          INSERT INTO fulfilled VALUES ('l','o','a','A',2,NULL);
          INSERT INTO entitlements VALUES ('A','tea','daily','0',NULL,0,10,NULL),
            ('A','tea','purchase','l','l',2,NULL,NULL);
        """)
        self.rejected("INSERT INTO daily_rotation VALUES (0,4,1,'tea')")
        self.rejected("INSERT INTO daily_rotation VALUES (1,1,1,'missing')")
        self.rejected("INSERT INTO orders VALUES ('o2','A','key',30,'EUR',0,'pending')")
        self.rejected("INSERT INTO provider_events SELECT * FROM provider_events")
        self.rejected("INSERT INTO fulfilled SELECT * FROM fulfilled")
        self.assertEqual(self.run_sql("""SELECT source FROM entitlements WHERE player_id='A' AND item_id='tea'
          AND from_ms<=10 AND (until_ms IS NULL OR until_ms>10) AND revoked_ms IS NULL""").fetchall(), [('purchase',)])


if __name__ == "__main__":
    unittest.main()
