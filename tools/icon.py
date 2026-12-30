# Dulo's app icon as a studio photograph: a platinum D that holds a camera lens, on a sapphire tile.
# From the project folder: blender -b --factory-startup --python tools/icon.py [-- folder size_factor]
# Needs Blender 4.5 LTS. Writes icon.png, icon-small.png and hero.png (into assets/ by default).
import bpy, math, os, sys
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
FOLDER = os.path.abspath(args[0] if args else 'assets')
FACTOR = float(args[1]) if len(args) > 1 else 1.0


def rgb(h):  # sRGB hex to the linear RGBA that Blender wants
    s = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in s) + (1,)


def material(name, color='#000000', **inputs):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    shader = m.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = rgb(color)
    for key, value in inputs.items():
        shader.inputs[key.replace('_', ' ')].default_value = value
    return m


def glass(name, film, tint='#ffffff', ior=1.5):  # the thin film gives the colored reflections of a coated lens
    return material(name, tint, Roughness=0.0, IOR=ior, Transmission_Weight=1.0, Thin_Film_Thickness=film, Thin_Film_IOR=1.38)


def chain(mat, *kinds):
    return [mat.node_tree.nodes.new('ShaderNode' + kind) for kind in kinds]


def add(name, data, mat=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    if mat: data.materials.append(mat)
    obj.location = location
    return obj


def slab(name, outlines, mat, height, bevel, z, steps):  # flat outlines (the second one is a hole), extruded and rounded
    data = bpy.data.curves.new(name, 'CURVE')
    data.dimensions, data.fill_mode = '2D', 'BOTH'
    for points in outlines:
        spline = data.splines.new('POLY')
        spline.points.add(len(points) - 1)
        for point, (x, y) in zip(spline.points, points): point.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
    data.extrude = max(0.0001, height / 2 - bevel)
    data.bevel_depth, data.bevel_resolution, data.offset = bevel, steps, -bevel
    obj = add(name, data, mat, (0, 0, z + height / 2))
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
    obj.select_set(False)
    return obj


def turned(name, profile, mat, location, n=1024, sharp=32):  # a profile of (radius, height) turned around the axis
    mesh = bpy.data.meshes.new(name)
    circle = [(math.cos(2 * math.pi * i / n), math.sin(2 * math.pi * i / n)) for i in range(n)]
    verts = [(r * x, r * y, h) for r, h in profile for x, y in circle]
    faces = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i)
             for j in range(len(profile) - 1) for i in range(n)]
    mesh.from_pydata(verts, [], faces)
    obj = add(name, mesh, mat, location)
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=math.radians(sharp))
    return obj


def dome(name, radius, curvature, mat, location, thick):  # a lens element
    rise = curvature - math.sqrt(curvature ** 2 - radius ** 2)
    radii = [radius * i / 160 for i in range(161)]
    profile = [(max(r, 1e-4), math.sqrt(curvature ** 2 - r ** 2) - curvature + rise) for r in radii]
    profile += [(radius, -thick * 0.02), (radius, -thick), (radius * 0.999, -thick), (1e-4, -thick)]
    return turned(name, profile, mat, location, 512, sharp=180)


def arc(x, y, r, start, sweep, count):
    angles = (start - sweep * i / count for i in range(count + 1))
    return [(x + r * math.cos(a), y + r * math.sin(a)) for a in angles]


def letter(height, left, cx, inset=0.0):  # a D: its round part is half a circle around (cx, 0)
    r = height / 2 - inset
    x = cx - left + inset
    corner = max(0.12, 0.95 - inset)
    return (arc(cx, 0, r, math.pi / 2, math.pi, 96)
            + arc(x + corner, -r + corner, corner, -math.pi / 2, math.pi / 2, 24)
            + arc(x + corner, r - corner, corner, math.pi, math.pi / 2, 24))


def iris(mat, center, hole, disc, z):  # nine flat, slightly tilted blades: each one's right end lies over the next
    mesh = bpy.data.meshes.new('iris')
    verts, faces, shades = [], [], []
    half = math.sqrt(disc ** 2 - hole ** 2)
    for i in range(9):
        a = 2 * math.pi * i / 9 + 0.2
        nx, ny = math.cos(a), math.sin(a)
        first = len(verts)
        for j in range(65):
            v = -half + 2 * half * j / 64
            far = math.sqrt(max(disc ** 2 - v * v, hole ** 2))
            for k in range(25):
                u = hole + (far - hole) * k / 24
                verts.append((nx * u - ny * v, ny * u + nx * v, 0.05 * v))
                # darker towards the rim, with a bright line along the edge of the opening
                shades.append(max(0.16, 1 - (u - hole) / (disc - hole) / 0.75) if u - hole > 0.012 else 1.7)
        faces += [(q, q + 1, q + 26, q + 25) for q in (first + 25 * j + k for j in range(64) for k in range(24))]
    mesh.from_pydata(verts, [], faces)
    layer = mesh.color_attributes.new('shade', 'FLOAT_COLOR', 'POINT')
    for point, x in zip(layer.data, shades): point.color = (x, x, x, 1)
    read, tint = chain(mat, 'VertexColor', 'Mix')
    read.layer_name, tint.data_type, tint.blend_type = 'shade', 'RGBA', 'MULTIPLY'
    tint.inputs[0].default_value, tint.inputs[6].default_value = 1, rgb('#6e7a9a')
    links = mat.node_tree.links
    links.new(read.outputs[0], tint.inputs[7])
    links.new(tint.outputs[2], mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    return add('iris', mesh, mat, (*center, z))


def softbox(name, location, size, power, color='#ffffff', target=(0, 0, 0)):
    data = bpy.data.lights.new(name, 'AREA')
    data.shape = 'RECTANGLE'
    data.size, data.size_y = size
    data.energy, data.color = power, rgb(color)[:3]
    obj = add(name, data, location=location)
    obj.rotation_euler = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y').to_euler()
    return obj


def collection(name, objects):
    group = bpy.data.collections.new(name)
    for obj in objects: group.objects.link(obj)
    return group


def use_fastest_device():
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
        except TypeError:  # this Blender build does not have it
            continue
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            for d in prefs.devices: d.use = d.type == kind
            return 'GPU'
    return 'CPU'


def build_scene(detailed, diameter, stroke, lens, bevel, shine, sky_power, fill_power):
    """detailed: brushed metal, sheen on the face and an iris in the lens. Without them it reads better when tiny."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    cycles = scene.cycles
    cycles.device = use_fastest_device()
    cycles.use_denoising, cycles.denoiser = True, 'OPENIMAGEDENOISE'
    cycles.max_bounces, cycles.transmission_bounces, cycles.glossy_bounces = 24, 16, 8
    cycles.caustics_reflective = cycles.caustics_refractive = True
    cycles.blur_glossy = 0.2
    scene.render.film_transparent = True
    scene.render.image_settings.file_format, scene.render.image_settings.color_mode = 'PNG', 'RGBA'
    scene.view_settings.view_transform = 'Khronos PBR Neutral'

    # Tile: anodised sapphire, lighter towards the top
    tile = material('tile', Roughness=0.36, Metallic=1.0)
    coords, split, span, mix = chain(tile, 'TexCoord', 'SeparateXYZ', 'MapRange', 'Mix')
    span.inputs['From Min'].default_value, span.inputs['From Max'].default_value = -5, 5
    mix.data_type = 'RGBA'
    mix.inputs[6].default_value, mix.inputs[7].default_value = rgb('#0b1d8f'), rgb('#3767ff')
    link = tile.node_tree.links.new
    link(coords.outputs['Object'], split.inputs[0])
    link(split.outputs['Y'], span.inputs['Value'])
    link(span.outputs['Result'], mix.inputs[0])
    link(mix.outputs[2], tile.node_tree.nodes['Principled BSDF'].inputs['Base Color'])

    metal = material('metal', '#eceef4', Metallic=1.0, Roughness=0.30)
    piano = material('piano', '#04050a', Roughness=0.08, Coat_Weight=1.0, Coat_Roughness=0.02)
    if detailed:
        # brushing: noise stretched along x varies the roughness and dents the surface
        coords, stretch, grain, rough, bump = chain(metal, 'TexCoord', 'Mapping', 'TexNoise', 'MapRange', 'Bump')
        stretch.inputs['Scale'].default_value = (0.35, 60, 1)
        grain.inputs['Scale'].default_value, grain.inputs['Detail'].default_value = 1.6, 6
        rough.inputs['To Min'].default_value, rough.inputs['To Max'].default_value = 0.30 * 0.75, 0.30 * 1.3
        bump.inputs['Strength'].default_value, bump.inputs['Distance'].default_value = 0.10 * 0.7, 0.02
        shader, link = metal.node_tree.nodes['Principled BSDF'], metal.node_tree.links.new
        shader.inputs['Anisotropic'].default_value = 0.55
        link(coords.outputs['Object'], stretch.inputs[0])
        link(stretch.outputs[0], grain.inputs['Vector'])
        link(grain.outputs['Fac'], rough.inputs['Value'])
        link(rough.outputs[0], shader.inputs['Roughness'])
        link(grain.outputs['Fac'], bump.inputs['Height'])
        link(bump.outputs[0], shader.inputs['Normal'])

        # sheen: a soft diagonal glint painted on, because no light would put one exactly there
        coords, turn, fade, ramp = chain(piano, 'TexCoord', 'Mapping', 'TexGradient', 'ValToRGB')
        turn.inputs['Rotation'].default_value = (0, 0, math.radians(-52))
        turn.inputs['Scale'].default_value = (0.2, 0.2, 1)
        turn.inputs['Location'].default_value = (0.42, 0, 0)
        ramp.color_ramp.interpolation = 'EASE'
        near, far = ramp.color_ramp.elements
        near.position, near.color = 0.0, rgb('#4a5676')
        far.position, far.color = 0.62, rgb('#000000')
        shader, link = piano.node_tree.nodes['Principled BSDF'], piano.node_tree.links.new
        link(coords.outputs['Object'], turn.inputs[0])
        link(turn.outputs[0], fade.inputs[0])
        link(fade.outputs['Fac'], ramp.inputs[0])
        link(ramp.outputs[0], shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = 0.55 * 0.7

    # Tile and letter
    radius = diameter / 2
    left = radius * 0.93  # from the middle of the round part to the straight side
    cx = (left - radius) / 2 + 0.05
    at = (cx, 0)
    squircle = []
    for i in range(400):
        t = 2 * math.pi * i / 400
        squircle.append(tuple(5 * math.copysign(abs(v) ** 0.4, v) for v in (math.cos(t), math.sin(t))))
    body = slab('tile', [squircle], tile, 1.2, 0.34, -1.2, 14)
    drill = turned('drill', [(1e-4, -0.9), (lens - 0.1, -0.9), (lens - 0.1, 0.5), (1e-4, 0.5)], None, (*at, 0), 96)
    cut = body.modifiers.new('hole', 'BOOLEAN')
    cut.object, cut.solver = drill, 'EXACT'
    drill.hide_render = True
    outlines = [letter(diameter, left, cx), letter(diameter, left, cx, stroke)]
    ring = slab('ring', outlines, metal, 0.95, bevel, -0.02, 12)
    hole = [(cx + (lens - 0.14) * math.cos(a), (lens - 0.14) * math.sin(a)) for a in (2 * math.pi * i / 160 for i in range(160))]
    slab('face', [letter(diameter, left, cx, stroke - 0.2), hole], piano, 0.42, 0.02, -0.02, 3)

    # Lens: a metal ring, a barrel of stepped ridges and a light deep inside
    base = 0.40
    gun = material('gun', '#4a4e59', Metallic=1.0, Roughness=0.2)
    profile = [(lens, 0), (lens, 0.26), (lens - 0.03, 0.33), (lens - 0.09, 0.355), (lens - 0.13, 0.335), (lens - 0.17, 0.20), (lens - 0.20, 0.10)]
    lens_ring = turned('lens ring', profile, gun, (*at, base))
    inside = lens - 0.17
    steps = []
    for i in range(7):
        r = inside * (1 - (0.2 if detailed else 0.275) / 7 * i)
        z = 0.10 - 0.85 / 7 * i
        steps += [(r, z), (r, z - 0.55 / 7), (r - inside * 0.15 / 7, z - 0.70 / 7), (r - inside * 0.15 / 7, z - 0.85 / 7)]
    turned('barrel', steps, material('barrel', '#08090d', Roughness=0.38, Metallic=0.3), (*at, base))
    bottom_r, bottom_z = steps[-1]

    # The light deep inside, as if there were a sky behind the glass.
    hole_r = inside * 0.46  # opening of the iris
    wide = hole_r * 1.6 if detailed else bottom_r * 1.02
    glow = bpy.data.materials.new('glow')
    glow.use_nodes = True
    glow.node_tree.nodes.clear()
    coords, mapping, gradient, ramp, emission, output = chain(glow, 'TexCoord', 'Mapping', 'TexGradient', 'ValToRGB', 'Emission', 'OutputMaterial')
    gradient.gradient_type = 'SPHERICAL'
    mapping.inputs['Scale'].default_value = (1 / wide, 1 / wide, 1)
    mapping.inputs['Location'].default_value = (0, 0.42, 0) if detailed else (-0.10, 0.26, 0)
    link = glow.node_tree.links.new
    link(coords.outputs['Object'], mapping.inputs[0])
    link(mapping.outputs[0], gradient.inputs[0])
    link(gradient.outputs[0], ramp.inputs[0])
    link(ramp.outputs[0], emission.inputs[0])
    link(emission.outputs[0], output.inputs[0])
    colors = ramp.color_ramp
    colors.interpolation = 'EASE'
    colors.elements[0].position, colors.elements[0].color = 0.0, rgb('#01020a')
    colors.elements[1].position, colors.elements[1].color = 1.0, rgb('#9af4ff')
    for position, color in ((0.22, '#4322d8'), (0.58, '#0d50ff')):
        colors.elements.new(position).color = rgb(color)
    emission.inputs['Strength'].default_value = shine
    turned('glow', [(bottom_r, 0), (1e-4, 0)], glow, (*at, base + bottom_z + 0.01))

    if detailed:
        blade = material('blade', Metallic=0.0, Roughness=0.5, Coat_Weight=0.4, Coat_Roughness=0.3)
        blades = iris(blade, at, hole_r, inside * 0.95, base - 0.55)
        turned('light', [(hole_r * 1.6, 0), (1e-4, 0)], glow, (*at, base - 0.55 - 0.16))
        rear = dome('rear element', inside * 0.60, inside * 1.05, glass('rear', 330, '#e6ecff', 1.55), (*at, base - 0.40), 0.05)
    else:
        rear = dome('rear element', inside * 0.55, inside * 0.80, glass('rear', 0, '#e6ecff', 1.62), (*at, base - 0.52), 0.08)
    middle = dome('middle element', inside * 0.80, inside * 1.5, glass('middle', 240 if detailed else 118, '#eef2ff', 1.55), (*at, base - 0.16), 0.06)
    front = dome('front element', inside, inside * 1.5, glass('front', 0), (*at, base + 0.08), 0.05)
    elements = (front, middle, rear)
    for element in elements: element.visible_shadow = False  # or the light behind them would be shaded

    # Studio
    softbox('key', (-7, 11, 12), (10, 5), 2600)
    fill = softbox('fill', (10, -3, 12), (3, 10), fill_power, '#a9bfff')
    rim = softbox('rim', (-13, -5, 7), (2.5, 11), 520, '#c7d4ff')
    top = softbox('top', (3, 14, 5), (12, 2), 700)
    sky = softbox('sky', (-5, 9, 15), (13, 9), sky_power, '#f4f6ff')
    # the big soft sky only makes the metal shine; on the tile and the glass it would wash out the color
    sky.light_linking.receiver_collection = collection('metal only', (ring, lens_ring))
    # these three would show as white patches in the glass
    not_glass = collection('not the glass', elements)
    for entry in not_glass.collection_objects: entry.light_linking.link_state = 'EXCLUDE'
    for light in (fill, rim, top): light.light_linking.receiver_collection = not_glass
    if detailed:
        # a lamp for the blades alone; only they cast its shadows, so the glass in front does not block it
        lamp = softbox('lamp', (cx - 3, 5, 7), (3, 3), 420, '#c9d6ff', (cx, 0, 0))
        lamp.light_linking.receiver_collection = collection('iris only', (blades,))
        lamp.light_linking.blocker_collection = collection('iris shadows', (blades,))

    world = scene.world = bpy.data.worlds.new('world')
    world.use_nodes = True
    background = world.node_tree.nodes['Background']
    background.inputs[0].default_value = rgb('#20263a')
    background.inputs[1].default_value = 0.35

    scene.camera = add('camera', bpy.data.cameras.new('camera'))


def render(name, size, eye=None):  # from straight ahead, or from `eye` looking at the middle
    scene = bpy.context.scene
    camera = scene.camera
    if eye:
        camera.location = eye
        ahead = -Vector(eye).normalized()
        right = ahead.cross(Vector((0, 1, 0))).normalized()
        camera.rotation_euler = Matrix((right, right.cross(ahead), -ahead)).transposed().to_euler()
        camera.data.lens = 78
    else:
        camera.location = (0, 0, 46)  # far and long, so there is hardly any perspective
        camera.data.lens = 36 * 46 / 10.06
    scene.render.resolution_x = scene.render.resolution_y = round(size * FACTOR)
    scene.cycles.samples = 256
    scene.render.filepath = os.path.join(FOLDER, name)
    bpy.ops.render.render(write_still=True)


build_scene(True, diameter=6.6, stroke=1.04, lens=1.88, bevel=0.16, shine=1.8, sky_power=1500, fill_power=420)
render('icon.png', 1024)
render('hero.png', 1000, eye=(-9, -10, 22))
# for 32 px and below: bigger D, thicker stroke, less detail, more light
build_scene(False, diameter=7.8, stroke=1.5, lens=1.75, bevel=0.2, shine=2.6, sky_power=4200, fill_power=1400)
render('icon-small.png', 256)
