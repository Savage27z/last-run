"""blender -b --python build_revolver.py -- <out.glb>
Original model. Modelled in millimetres: +X is the muzzle, +Z is up, the barrel axis is z = 0."""
import bpy, bmesh, math, sys
from mathutils import Vector

OUT = sys.argv[sys.argv.index('--') + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)
coll = bpy.context.scene.collection
MATS = {}
for name, color, metal, rough in [('steel', (.045, .05, .06), 1, .3), ('wood', (.25, .1, .05), 0, .4), ('brass', (.75, .5, .2), 1, .3),
                                  ('copper', (.7, .32, .18), 1, .35), ('bore', (.004, .004, .004), .3, .8), ('bright', (.5, .5, .5), 1, .28)]:
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Metallic'].default_value = metal
    bsdf.inputs['Roughness'].default_value = rough
    MATS[name] = m

def obj(name, verts, faces, mat, origin=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    o = Vector(origin)
    me.from_pydata([Vector(v) - o for v in verts], [], faces)
    ob = bpy.data.objects.new(name, me)
    ob.location = o
    coll.objects.link(ob)
    me.materials.append(MATS[mat])
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    return ob

def prism(name, outline, half, mat, origin=(0, 0, 0)):
    n = len(outline)
    v = [(x, -half, z) for x, z in outline] + [(x, half, z) for x, z in outline]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return obj(name, v, f, mat, origin)

def lathe(name, profile, mat, center=(0, 0), seg=48, origin=None, axis='x'):
    """profile: (distance along axis, radius) pairs."""
    v, f = [], []
    cy, cz = center
    for x, r in profile:
        for i in range(seg):
            a = 2 * math.pi * i / seg
            v.append((x, cy + r * math.cos(a), cz + r * math.sin(a)) if axis == 'x' else (cy + r * math.cos(a), x, cz + r * math.sin(a)))
    for j in range(len(profile) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            f.append((j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i))
    f.append(tuple(range(seg)))
    f.append(tuple(range((len(profile) - 1) * seg, len(profile) * seg)))
    return obj(name, v, f, mat, origin or (0, 0, 0))

def loft(name, rings, mat, seg=40, power=2.4):
    v, f = [], []
    for i, (x, z, d, w) in enumerate(rings):
        a, b = rings[max(0, i - 1)], rings[min(len(rings) - 1, i + 1)]
        t = Vector((b[0] - a[0], b[1] - a[1])).normalized()
        for k in range(seg):
            ang = 2 * math.pi * k / seg
            c, s = math.cos(ang), math.sin(ang)
            sc = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
            v.append((x + t.y * -c * sc * d, s * sc * w, z + t.x * c * sc * d))
    for j in range(len(rings) - 1):
        for i in range(seg):
            k = (i + 1) % seg
            f.append((j * seg + i, j * seg + k, (j + 1) * seg + k, (j + 1) * seg + i))
    f += [tuple(range(seg)), tuple(range((len(rings) - 1) * seg, len(rings) * seg))]
    return obj(name, v, f, mat)

def spline(points, steps=10):
    out = []
    p = [Vector(q) for q in points]
    p = [2 * p[0] - p[1]] + p + [2 * p[-1] - p[-2]]
    for i in range(1, len(p) - 2):
        for s in range(steps):
            t = s / steps
            out.append(.5 * ((2 * p[i]) + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t * t + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3))
    return out + [p[-2]]

def ribbon(name, points, thick, half, mat, origin=(0, 0, 0), taper=None):
    path = spline(points)
    left, right = [], []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        w = thick / 2 * (1 if taper is None else 1 + (taper - 1) * i / (len(path) - 1))
        left.append((p.x - t.y * w, p.y + t.x * w)); right.append((p.x + t.y * w, p.y - t.x * w))
    n = len(path)
    v = []
    for l, r in zip(left, right):
        v += [(l[0], -half, l[1]), (l[0], half, l[1]), (r[0], half, r[1]), (r[0], -half, r[1])]
    f = [(4 * i + a, 4 * i + (a + 1) % 4, 4 * i + 4 + (a + 1) % 4, 4 * i + 4 + a) for i in range(n - 1) for a in range(4)]
    f += [(0, 1, 2, 3), tuple(4 * (n - 1) + a for a in range(4))]
    return obj(name, v, f, mat, origin)

def cut(target, tools, op='DIFFERENCE'):
    for t in tools:
        m = target.modifiers.new('b', 'BOOLEAN'); m.object = t; m.operation = op; m.solver = 'EXACT'
        apply(target)
        bpy.data.objects.remove(t)

def apply(o):
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o.modifiers.clear(); o.data = me

def finish(o, bevel=.7, seg=3, angle=35):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.01)
    bmesh.ops.dissolve_limit(bm, angle_limit=math.radians(1), verts=bm.verts, edges=bm.edges)
    bm.to_mesh(o.data); bm.free()
    if bevel:
        m = o.modifiers.new('bv', 'BEVEL'); m.width = bevel; m.segments = seg; m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(angle); m.use_clamp_overlap = True; m.miter_outer = 'MITER_ARC'
        apply(o)
    for p in o.data.polygons: p.use_smooth = True
    bm = bmesh.new(); bm.from_mesh(o.data)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(48))
    uv = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        a = max(range(3), key=lambda i: abs(n[i]))
        for l in face.loops:
            c = l.vert.co
            l[uv].uv = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[a][0] / 90, ((c.y, c.z), (c.x, c.z), (c.x, c.y))[a][1] / 90
    bm.to_mesh(o.data); bm.free()
    w = o.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.weight = 80
    apply(o)
    return o

def box(x0, x1, y0, y1, z0, z1):
    return prism('cut', [(x0, z0), (x1, z0), (x1, z1), (x0, z1)], (y1 - y0) / 2, 'steel') if y0 == -y1 else None

body = []
frame = prism('frame', [(31, 14), (24, 15.2), (-27, 15.2), (-33, 13), (-36, 6), (-41, 1), (-47, -6), (-50, -14), (-52, -30), (-60, -52), (-44, -60), (-34, -48), (-22, -45.5), (24, -45.5), (31, -39)], 7.4, 'steel')
shield = lathe('shield', [(-31, 13), (-28, 18), (-22.6, 19.6)], 'steel', (0, -13), 64)
cut(frame, [shield], 'UNION')
cut(frame, [box(-22.6, 22.8, -40, 40, -36.2, 8), box(-70, -28, -3.7, 3.7, -16, 40), box(-20, 6, -2.6, 2.6, -60, -36), box(-26, 10, -1.2, 1.2, 14, 30)])
body.append(finish(frame, 1.1, 3))

barrel = lathe('barrel', [(24, 11), (33, 11), (35, 10.2), (148, 8.6), (152, 8.6), (153.4, 7.4), (153.4, 5.2), (152, 4.6), (90, 4.6)], 'steel', seg=64)
body.append(finish(barrel, 0))
body.append(finish(lathe('borehole', [(151.9, 4.7), (90.5, 4.7)], 'bore', seg=32), 0))
rib = prism('rib', [(28, 7), (150, 6), (150, 10.2), (30, 13.4), (24, 14.8)], 2.8, 'steel')
body.append(finish(rib, .6, 2))
body.append(finish(prism('sight', [(126, 9), (149, 9), (148.5, 17.5), (145, 18.4), (140, 17.2)], 1.5, 'steel'), .4, 2))
lug = lathe('lug', [(24, 7.6), (60, 7.2), (64, 5.6)], 'steel', (0, -14), 40)
web = prism('web', [(24, -16), (24, -4), (112, -4), (70, -9), (62, -14)], 3.4, 'steel')
cut(lug, [web], 'UNION')
body.append(finish(lug, .5, 2))
body.append(finish(lathe('rod', [(60, 2.6), (92, 2.6), (92.5, 3.9), (99, 4.1), (100, 3.4)], 'bright', (0, -14), 28), .3, 2))
guard = ribbon('guard', [(22, -44.5), (17, -58), (3, -69), (-15, -70), (-29, -62), (-36, -50)], 2.6, 4.2, 'steel')
body.append(finish(guard, .9, 3))
for x, z, r in [(12, -42, 2.6), (-14, -41.5, 2.3), (-29, -36, 2.8), (27, -30, 2.2)]:
    s = lathe('screw', [(-8.1, r), (8.1, r)], 'bright', (x, z), 24, axis='y')
    cut(s, [box(x - .35, x + .35, -9, 9, z - 5, z + 5)] if False else [])
    body.append(finish(s, .35, 2))
latch = prism('latch', [(-44, -8), (-30, -6), (-28, -11), (-31, -15), (-43, -14)], 9.4, 'steel')
body.append(finish(latch, .9, 3))

grip = loft('grip', [(-43, -16, 9, 6.6), (-45, -22, 13.5, 8.6), (-48, -32, 15.5, 11), (-53, -48, 15.2, 13.4), (-59, -64, 15.6, 14.8), (-66, -80, 17.4, 15.8), (-73, -96, 19.6, 16.4), (-77, -106, 19.4, 15.4), (-78.5, -110, 17, 13), (-79.2, -111.6, 12, 9)], 'wood', 48)
body.append(finish(grip, 0))
body.append(finish(lathe('medallion', [(-13.2, 4.4), (13.2, 4.4)], 'brass', (-50, -38), 32, axis='y'), .5, 2))
ring = ribbon('lanyard', [(-74, -110), (-71, -117), (-77, -121), (-84, -118), (-83, -111)], 1.8, .9, 'bright')
body.append(finish(ring, .4, 2))

bpy.ops.object.select_all(action='DESELECT')
for o in body: o.select_set(True)
bpy.context.view_layer.objects.active = body[0]
bpy.ops.object.join()
body[0].name = 'body'

hammer = prism('hammer', [(-37, -22), (-30, -22), (-28.6, -4), (-28, 3), (-25.4, 4), (-25.4, 7.4), (-28.4, 9), (-31, 12.5), (-38, 14.6), (-46, 18.4), (-53, 20.4), (-54.4, 18.2), (-49, 13.4), (-43, 8), (-40, 2), (-39, -10)], 3.3, 'steel', (-33, 0, -20))
finish(hammer, .8, 3)
trigger = ribbon('trigger', [(-3, -40), (-6, -47), (-7.4, -54), (-5, -60), (-1, -64)], 5, 2.5, 'bright', (-4, 0, -42), .5)
finish(trigger, .7, 3)

def cylinder(count, radius, offset, hole):
    axis = -offset
    c = lathe(f'cylinder{count}', [(-20.4, radius - 1.4), (-19.6, radius), (19.4, radius), (21, radius - 1.6)], 'steel', (0, axis), 96)
    cuts = []
    for i in range(count):
        a = math.pi / 2 + 2 * math.pi * i / count
        cuts.append(lathe('c', [(-30, hole), (30, hole)], 'bore', (offset * math.cos(a), axis + offset * math.sin(a)), 28))
        b = a + math.pi / count
        fr = radius + 2.3
        cuts.append(lathe('f', [(-3, .4), (-1, 2.6), (2, 4.4), (30, 4.6)], 'steel', (fr * math.cos(b), axis + fr * math.sin(b)), 28))
        d = a + math.pi / count * .35
        cuts.append(lathe('n', [(-15, 1.5), (-10, 1.5)], 'steel', ((radius + .6) * math.cos(d), axis + (radius + .6) * math.sin(d)), 12))
    c.data.materials.append(MATS['bore'])
    cut(c, cuts)
    star = lathe('star', [(-21.9, 4.2), (-20, 5.2), (21.4, 5.2), (22, 3)], 'bright', (0, axis), count * 4)
    finish(c, .45, 2)
    finish(star, .4, 2)
    bpy.ops.object.select_all(action='DESELECT')
    star.select_set(True); c.select_set(True)
    bpy.context.view_layer.objects.active = c
    bpy.ops.object.join()
    c.data.transform(__import__('mathutils').Matrix.Translation((0, 0, offset)))
    c.location = (0, 0, axis)

cylinder(6, 19.6, 12.3, 4.75)
cylinder(8, 20.6, 14.0, 4.25)

rnd = lathe('round', [(0, 4.9), (.4, 5.3), (1.5, 5.3), (1.9, 4.5), (2.6, 4.6), (31.5, 4.55), (32, 4.3)], 'brass', (0, 60), 32, (0, 0, 60))
finish(rnd, .15, 2)
tip = lathe('tip', [(31, 4.35), (35, 4.3), (39, 3.6), (42, 2.4), (43.4, 1.1)], 'copper', (0, 60), 32, (0, 0, 60))
finish(tip, 0)
bpy.ops.object.select_all(action='DESELECT')
tip.select_set(True); rnd.select_set(True)
bpy.context.view_layer.objects.active = rnd
bpy.ops.object.join()

for o in bpy.data.objects:
    o.scale = (.001,) * 3
    o.location = o.location * .001
    print('PART', o.name, len(o.data.polygons), len(o.data.vertices), [m.name for m in o.data.materials])
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_tangents=False)
