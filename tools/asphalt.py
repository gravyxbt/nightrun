"""Build Shinsei's rainy road material with TextureCraft + MaterialCraft.

The editable source pair is compact. Only the packed, tileable maps go to WebGL.
Run with --author to recreate the two projects from these graph definitions.
"""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / 'sources' / 'materials'
DEST = ROOT / 'public' / 'textures'
TEX = os.getenv('TEXTURECRAFT', '/Applications/TextureCraft.app/Contents/MacOS/texturecraft-cli')
MAT = os.getenv('MATERIALCRAFT', '/Applications/MaterialCraft.app/Contents/MacOS/materialcraft-cli')
STONE = SOURCES / 'Kanda-Asphalt.tcraft'
RAIN = SOURCES / 'After-Rain.sbs'
SIZE = 1024


def run(*args):
    p = subprocess.run(list(map(str, args)), capture_output=True, text=True)
    if p.returncode:
        raise RuntimeError(p.stderr + p.stdout[-1300:])
    return p.stdout


def batch(tool, filename, source, steps, dest):
    filename.write_text(json.dumps({'open': str(source), 'steps': steps, 'save': str(dest)}))
    run(tool, *(['--no-prefs'] if tool == TEX else []), 'batch', filename)


def stone(folder):
    # The three courses use different grain sizes. The roller leaves raised grit
    # exposed through the smoother surface along tire paths.
    plane = folder / 'blank.tcraft'
    run(TEX, '--no-prefs', 'new', 'builtin:plane', plane, '--resolution', SIZE)
    steps = []

    def layer(name, kind, scale, seed, contrast, strength, mode='normal'):
        steps.append({'id': 'layer.add.fill', 'params': {'name': name}})
        steps.append({'id': 'layer.fill.set', 'params': {
            'channel': 'height', 'procedural': kind, 'scale': scale, 'seed': seed,
            'contrast': contrast, 'solo': True,
        }})
        steps.append({'id': 'layer.blend', 'params': {
            'channel': 'height', 'opacity': strength, 'mode': mode,
        }})

    layer('Crushed andesite', 'voronoi', 172, 137, 1.14, 1.0)
    layer('Stone chips', 'noise', 390, 711, 1.5, .48)
    layer('Rolled aggregate', 'grunge', 47, 819, 1.36, .36, 'overlay')
    layer('Hairline scuffs', 'scratches', 26, 18, .82, .14, 'multiply')
    steps.append({'id': 'layer.add.fill', 'params': {'name': 'Worn binder'}})
    steps.append({'id': 'layer.fill.set', 'params': {
        'channel': 'roughness', 'procedural': 'clouds', 'scale': 11,
        'seed': 927, 'contrast': 1.47, 'solo': True,
    }})
    batch(TEX, folder / 'course.json', plane, steps, STONE)


def water(folder):
    # A broad wetness field, a second irregular shoreline and a micro surface
    # pickup feed the reflection and roughness channels independently.
    base = folder / 'blank.sbs'
    run(MAT, 'new', 'empty', base, '--name', 'After_Rain', '--size', SIZE)
    steps = []
    node_id = 0

    def step(command, **params):
        steps.append({'id': command, 'params': params})

    def library(name, x, y, scale, label):
        nonlocal node_id
        node_id += 1
        step('library.add', entry=f'sbs://noise_{name}_v2.sbs#{name}', at=[x, y])
        step('graph.node.rename', id=node_id, label=label)
        step('graph.node.param', id=node_id, param='scale', value=scale)
        return node_id

    def node(kind, x, y, links, **params):
        nonlocal node_id
        node_id += 1
        step('graph.node.add', **{'def': kind, 'at': [x, y], 'params': params})
        for port, src in links.items():
            step('graph.connect', **{'from': src, 'to': node_id, 'toPort': port})
        return node_id

    def output(src, name, y, usage):
        node('output', 1180, y, {'input': src}, identifier=name, usage=usage)

    basin = library('clouds_2', -260, 0, 1, 'Standing water')
    lace = library('moisture_noise_1', -260, 240, 1, 'Runoff')
    flecks = library('bnw_spots_1', -260, 490, 2, 'Frayed boundaries')
    grit = library('gaussian_noise', -260, 780, 86, 'Pebbles')
    wet = node('blend', 40, 40, {'foreground': lace, 'background': basin}, opacity=.34)
    edge = node('blend', 320, 110, {'foreground': flecks, 'background': wet}, opacity=.12)
    waterline = node('blur', 590, 110, {'input': edge}, intensity=.38)
    relief = node('blend', 50, 680, {'foreground': flecks, 'background': grit}, opacity=.35)
    surface = node('warp', 350, 640, {'input': relief, 'gradient': lace}, intensity=.26)
    normal = node('normal', 700, 730, {'input': surface}, opengl=True, intensity=1.13)
    output(waterline, 'Wetness', 100, 2)
    output(lace, 'Runoff', 340, 9)
    output(surface, 'Relief', 580, 4)
    output(normal, 'Ripples', 800, 1)
    batch(MAT, folder / 'wet.json', base, steps, RAIN)


def weathering(wear, flow):
    """Periodic, broken bitumen seams in a deformed Voronoi pattern."""
    from scipy.spatial import cKDTree

    rng = np.random.default_rng(5172)
    z, x = np.mgrid[:SIZE, :SIZE].astype(np.float32)
    for a, b in [(2.2, 1), (3, 3.8), (7.6, 11), (17, 35)]:
        for grid in x, z:
            bump = gaussian_filter(rng.normal(size=x.shape), b, mode='wrap')
            grid += bump * (a / bump.std())
    pts = np.stack([x.ravel(), z.ravel()], axis=-1) % SIZE
    tree = cKDTree(rng.random((49, 2)) * SIZE, boxsize=SIZE)
    near, _ = tree.query(pts, k=2)
    width = (near[:, 1] - near[:, 0]).reshape(x.shape)
    edges = np.exp(-np.square(width / 2.65))
    aged = np.clip(.21 + .21 * wear - .44 * flow, 0, 1)
    seam = gaussian_filter(edges * aged, .56, mode='wrap')
    return np.clip(seam * 1.6, 0, 1)


def bake(folder):
    run(TEX, '--no-prefs', 'export', STONE, folder / 'stone', '--format', 'png')
    run(MAT, 'export', RAIN, folder / 'wet', '--format', 'png', '--size', SIZE)

    def load(name):
        path = next(folder.glob('*/*_' + name + '.png'))
        a = np.asarray(Image.open(path), np.float32)
        return (a - a.mean(axis=(0, 1))) / a.std(axis=(0, 1))

    def pack(name, *channels):
        data = np.stack(channels, axis=-1)
        im = Image.fromarray(np.uint8(np.clip(data * 255 + .5, 0, 255)))
        path = DEST / (name + '.webp')
        im.save(path, quality=92, method=6)
        print('Packed', path.name, path.stat().st_size, 'bytes')

    # Put the highest frequency channel in green to survive chroma sampling.
    wear, flow = load('roughness'), load('Runoff')
    seam = weathering(wear, flow)
    grit = .78 * load('height') + .41 * load('Relief') + .18 * wear
    water = load('Wetness') * .79 + flow * .16 - wear * .21
    pack('asphalt', .5 + .201 * water, .5 + .205 * grit - .34 * seam, .04 + .95 * seam)

    # Normal.xy in tangent space. Retain low frequencies even in distant mips.
    n = .43 * load('Ripples')[:, :, :2] + .54 * load('normal')[:, :, :2]
    slope = gaussian_filter(flow + .65 * wear - 1.3 * seam, 1.35, mode='wrap')
    components = []
    for i in range(2):
        difference = np.roll(slope, 2, 1-i) - np.roll(slope, -2, 1-i)
        components.append(.5 + .175 * n[:, :, i] + .117 * difference/difference.std())
    pack('relief', *components, .5 + .172 * flow + .108 * wear)


if __name__ == '__main__':
    SOURCES.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(os.environ.get('MATERIAL_DEBUG_DIR', scratch)).resolve()
        root.mkdir(exist_ok=True, parents=True)
        if '--author' in sys.argv or not STONE.exists():
            stone(root)
        if '--author' in sys.argv or not RAIN.exists():
            water(root)
        bake(root)
