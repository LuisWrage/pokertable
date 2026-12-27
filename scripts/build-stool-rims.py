#!/usr/bin/env python3
"""
The league rims (scripts/table-skins/stools/<league>.webp) on the painted stool.

Each rim is a real ring, modelled and lit in Blender, seen straight from above and laid over the wood of
scripts/table-skins/stools/topdown.webp. The outline stays that of the stool, the light comes from the top of the picture as
it does in the photo. scripts/build-materials.py sets the ivory disc into the rims and writes the pictures of the game.

Run: python3 scripts/build-stool-rims.py [league ...]   (needs bpy 5, numpy and Pillow)
     python3 scripts/build-materials.py stools
"""
from math import cos, pi, sin
from pathlib import Path
import sys
import tempfile

import bpy
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
STOOLS = ROOT / 'scripts/table-skins/stools'
STOOL = STOOLS / 'topdown.webp'

SIZE = 512             # the stool picture
CENTRE = 255.25        # its middle, in pixels
OUTER = 254.0          # outer edge of the wood
INNER = 214.5          # just inside the wood, on the dark joint
OVER = 2               # rendered larger, then scaled down
WIDTH = (OUTER - INNER) / OUTER

STEPS = 720


def at(share: float) -> float:
    """Radius at a share of the rim's width, 0 = inner edge."""
    return 1 - WIDTH * (1 - share)


def mesh(name, verts, faces, material, smooth=True):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.materials.append(material)
    data.update()
    # The normals look up, whatever order the corners came in.
    if sum(p.normal.z for p in data.polygons) < 0:
        data.flip_normals()
    if smooth:
        data.shade_smooth()
        data.set_sharp_from_angle(angle=0.6)
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    return ob


def turned(name, profile, material, wave=None, steps=STEPS):
    """A profile [(share of the width, height)] turned around the middle; `wave(angle, share)` adds height."""
    n = len(profile)
    verts, faces = [], []
    for i in range(steps):
        a = 2 * pi * i / steps
        for share, z in profile:
            r = at(share)
            verts.append((r * cos(a), r * sin(a), (z + (wave(a, share) if wave else 0)) * WIDTH))
    for i in range(steps):
        j = (i + 1) % steps
        for k in range(n - 1):
            faces.append((i * n + k, i * n + k + 1, j * n + k + 1, j * n + k))
    return mesh(name, verts, faces, material)


def arc(a, b, height, base=0.0, n=14):
    """A bead or dome between two shares of the width."""
    return [(a + (b - a) * (1 - cos(pi * i / n)) / 2, base + height * sin(pi * i / n)) for i in range(n + 1)]


def metal(name, colour, roughness, brushed=0.0, grain=0.05):
    """Satin metal, turned on a lathe: the brush marks run around the ring."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    b = nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Metallic'].default_value = 1
    b.inputs['Roughness'].default_value = roughness
    b.inputs['Anisotropic'].default_value = brushed
    tangent = nodes.new('ShaderNodeTangent')
    tangent.direction_type, tangent.axis = 'RADIAL', 'Z'
    links.new(tangent.outputs['Tangent'], b.inputs['Tangent'])
    # Fine rings of slightly different roughness: distance from the middle drives the noise.
    where = nodes.new('ShaderNodeNewGeometry')
    length = nodes.new('ShaderNodeVectorMath')
    length.operation = 'LENGTH'
    noise = nodes.new('ShaderNodeTexNoise')
    noise.noise_dimensions = '1D'
    noise.inputs['Scale'].default_value = 260
    spread = nodes.new('ShaderNodeMapRange')
    spread.inputs['To Min'].default_value = roughness - grain
    spread.inputs['To Max'].default_value = roughness + grain
    links.new(where.outputs['Position'], length.inputs[0])
    links.new(length.outputs['Value'], noise.inputs['W'])
    links.new(noise.outputs[0], spread.inputs['Value'])
    links.new(spread.outputs['Result'], b.inputs['Roughness'])
    return m


def lacquer(name, colour, roughness=0.22):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = roughness
    b.inputs['Coat Weight'].default_value = 0.6
    b.inputs['Coat Roughness'].default_value = 0.12
    return m


# ---------- the leagues ----------

def bronze():
    """One broad, calm face of cast bronze with soft shoulders."""
    turned('body', [(0, 0), (0, 0.10), *[(0.04 + 0.92 * t, 0.12 + 0.13 * (1 - abs(2 * t - 1) ** 2.6)) for t in np.linspace(0, 1, 25)], (1, 0.10), (1, 0)],
           metal('bronze', (0.33, 0.172, 0.092), 0.45, 0.55, 0.08))


def silver():
    """A flat, brushed face between two chamfers, with one turned groove."""
    turned('body', [
        (0, 0), (0, 0.16), (0.13, 0.30), (0.60, 0.33), (0.63, 0.24), (0.68, 0.24), (0.71, 0.33), (0.87, 0.30), (1, 0.14), (1, 0),
    ], metal('silver', (0.66, 0.70, 0.76), 0.33, 0.6))


def gold():
    """A broad curved band with a raised lip on each side."""
    band = [(0.20 + 0.60 * t, 0.20 + 0.10 * (1 - (2 * t - 1) ** 2)) for t in np.linspace(0, 1, 19)]
    turned('body', [(0, 0), (0, 0.18), (0.05, 0.30), (0.12, 0.30), (0.17, 0.20), *band, (0.83, 0.20), (0.88, 0.30), (0.95, 0.30), (1, 0.18), (1, 0)],
           metal('gold', (0.78, 0.53, 0.22), 0.37, 0.6, 0.07))


def platinum():
    """A fluted band, like the bezel of a watch, inside a plain edge."""
    m = metal('platinum', (0.72, 0.82, 0.81), 0.36, 0.0, 0.03)
    flutes = 72
    band = metal('fluted', (0.66, 0.79, 0.78), 0.46, 0.0, 0.03)
    turned('body', [(0.28, 0.16), (0.32, 0.22), (0.80, 0.22), (0.84, 0.16)], band, lambda a, s: 0.013 * cos(flutes * a) if 0.3 < s < 0.82 else 0, STEPS * 2)
    turned('inner', [(0, 0), (0, 0.18), (0.06, 0.28), (0.22, 0.28), (0.29, 0.12)], m)
    turned('outer', [(0.83, 0.12), (0.88, 0.28), (0.95, 0.28), (1, 0.18), (1, 0)], m)


def diamond():
    """Cut like a stone: a crown of flat facets, every one catching another light."""
    sparkle()
    m = metal('diamond', (0.55, 0.78, 1.0), 0.1, 0.0, 0.02)
    n = 32
    rings = [(0.12, 0.10, 0.0), (0.34, 0.30, 0.5), (0.54, 0.46, 0.0), (0.72, 0.30, 0.5), (0.90, 0.10, 0.0)]
    tilt = np.random.default_rng(7).uniform(-0.07, 0.07, (len(rings), n))
    verts, faces = [], []
    for k, (share, z, shift) in enumerate(rings):
        r = at(share)
        verts += [(r * cos(2 * pi * (i + shift) / n), r * sin(2 * pi * (i + shift) / n), (z + tilt[k][i]) * WIDTH) for i in range(n)]
    for k in range(len(rings) - 1):
        ahead = rings[k][2] < rings[k + 1][2]
        for i in range(n):
            j = (i + 1) % n
            a, b, c, d = k * n + i, k * n + j, (k + 1) * n + i, (k + 1) * n + j
            faces += [(a, c, b), (b, c, d)] if ahead else [(a, c, d), (a, d, b)]
    mesh('facets', verts, faces, m, smooth=False)
    edge = metal('edge', (0.66, 0.78, 0.92), 0.3, 0.4)
    turned('inner', arc(0, 0.15, 0.2, 0.04), edge)
    turned('outer', arc(0.86, 1, 0.2, 0.04), edge)


def master():
    """Deep red lacquer between two gold lips. Darker than the vermilion that signals something at the table."""
    g = metal('gold', (0.78, 0.53, 0.22), 0.35, 0.5, 0.06)
    turned('body', [(0.24, 0.05), *arc(0.25, 0.74, 0.12, 0.14), (0.75, 0.05)], lacquer('urushi', (0.20, 0.010, 0.010), 0.2))
    turned('inner', [(0, 0), (0, 0.18), (0.06, 0.30), (0.19, 0.30), (0.26, 0.10)], g)
    turned('outer', [(0.73, 0.10), (0.79, 0.30), (0.94, 0.30), (1, 0.18), (1, 0)], g)


LEAGUES = {'bronze': bronze, 'silber': silver, 'gold': gold, 'platin': platinum, 'diamant': diamond, 'meister': master}


# ---------- light, camera, picture ----------

def room():
    """A dark room with one wide lamp above the top edge of the picture and a weak one opposite."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 96
    s.cycles.use_denoising = True
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = SIZE * OVER
    s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'

    world = bpy.data.worlds.new('room')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.62, 0.72, 0.9, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.22
    s.world = world

    def lamp(place, size, power, colour):
        light = bpy.data.lights.new('lamp', 'AREA')
        light.shape, light.size, light.energy, light.color = 'DISK', size, power, colour
        ob = bpy.data.objects.new('lamp', light)
        ob.location = place
        ob.rotation_euler = (-ob.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(ob)

    lamp((-0.8, 3.0, 4.2), 3.2, 330, (1.0, 0.95, 0.88))
    lamp((2.6, -2.4, 3.4), 1.6, 60, (0.8, 0.88, 1.0))

    camera = bpy.data.cameras.new('camera')
    camera.type = 'ORTHO'
    camera.ortho_scale = SIZE / OUTER
    ob = bpy.data.objects.new('camera', camera)
    ob.location = (0, 0, 5)
    bpy.context.collection.objects.link(ob)
    s.camera = ob
    return s


def sparkle():
    """A stone needs something to mirror: patches of light and shade all over the sky."""
    tree = bpy.context.scene.world.node_tree
    where = tree.nodes.new('ShaderNodeTexCoord')
    cells = tree.nodes.new('ShaderNodeTexVoronoi')
    cells.inputs['Scale'].default_value = 5.5
    grey = tree.nodes.new('ShaderNodeSeparateColor')
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.1, (0.10, 0.17, 0.30, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.95, (1.0, 1.0, 1.0, 1)
    middle = ramp.color_ramp.elements.new(0.6)
    middle.color = (0.36, 0.50, 0.70, 1)
    background = tree.nodes['Background']
    tree.links.new(where.outputs['Generated'], cells.inputs['Vector'])
    tree.links.new(cells.outputs['Color'], grey.inputs[0])
    tree.links.new(grey.outputs[0], ramp.inputs[0])
    tree.links.new(ramp.outputs[0], background.inputs['Color'])
    background.inputs['Strength'].default_value = 0.95


def ring_picture(league, folder):
    scene = room()
    LEAGUES[league]()
    scene.render.filepath = str(folder / f'{league}.png')
    bpy.ops.render.render(write_still=True)
    return Image.open(scene.render.filepath).convert('RGBA')


def on_stool(ring):
    """The rim over the wood, with its soft shadow on the cushion. The outline is that of the stool."""
    stool = Image.open(STOOL).convert('RGBA')
    shift = (CENTRE + 0.5 - SIZE / 2)
    ring = ring.resize((SIZE, SIZE), Image.LANCZOS).transform((SIZE, SIZE), Image.AFFINE, (1, 0, -shift, 0, 1, -shift), Image.BICUBIC)
    shadow = Image.new('RGBA', (SIZE, SIZE))
    shadow.putalpha(ring.getchannel('A').filter(ImageFilter.GaussianBlur(3.5)).point(lambda v: int(v * 0.6)))
    out = Image.alpha_composite(Image.alpha_composite(stool, shadow), ring)
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    edge = np.clip(OUTER + 0.5 - np.hypot(x - CENTRE, y - CENTRE), 0, 1)
    out.putalpha(Image.fromarray((edge * 255).astype('uint8')))
    return out


def main():
    with tempfile.TemporaryDirectory() as folder:
        for league in sys.argv[1:] or LEAGUES:
            on_stool(ring_picture(league, Path(folder))).save(STOOLS / f'{league}.webp', quality=92, method=6)
            print(league)


if __name__ == '__main__':
    main()
