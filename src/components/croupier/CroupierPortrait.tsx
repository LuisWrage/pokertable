import { useEffect, useRef } from 'react';
import { createFigure, MIDDLE_UP, RADIUS, type Pose } from '../../croupier/figure';
import { loadFigure } from '../../croupier/stage';
import { useReducedMotion } from '../../hooks/useReducedMotion';

/** Room around him for a jump and a lean, in his own height. */
const ABOVE = 0.42;
const SIDE = 0.62;
const TALL = 52;

/** The croupier in a line of text: he takes the pose once and stays. */
export default function CroupierPortrait({ pose }: { pose: Pose }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = !!useReducedMotion();
  useEffect(() => {
    let frame = 0;
    let gone = false;
    void loadFigure().then((image) => {
      const canvas = ref.current;
      const c = canvas?.getContext('2d');
      if (gone || !canvas || !c) return;
      const sharp = window.devicePixelRatio || 1;
      canvas.width = canvas.offsetWidth * sharp;
      canvas.height = canvas.offsetHeight * sharp;
      const figure = createFigure();
      if (reduced) figure.set(pose);
      else figure.want(pose);
      let before = performance.now();
      const draw = (now: number) => {
        figure.step(now / 1000, Math.min(0.05, (now - before) / 1000), 0, false, reduced);
        before = now;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, canvas.width, canvas.height);
        const lean = (figure.lean * Math.PI) / 180;
        // Leaning, he rolls a little to that side: his edge never slides over the ground.
        c.setTransform(sharp, 0, 0, sharp, sharp * (canvas.offsetWidth / 2 + lean * RADIUS * TALL), sharp * (canvas.offsetHeight - (MIDDLE_UP + figure.up) * TALL));
        c.rotate(lean);
        figure.paint(c, image, TALL, 0);
        if (!figure.still()) frame = requestAnimationFrame(draw);
      };
      frame = requestAnimationFrame(draw);
    }, () => undefined);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [pose, reduced]);
  return <canvas ref={ref} className="croupier-portrait" style={{ width: 2 * SIDE * TALL, height: (1 + ABOVE) * TALL }} aria-hidden />;
}
