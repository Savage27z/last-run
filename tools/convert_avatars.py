"""blender -b --python convert_avatars.py -- <art dir> <out dir>"""
import bpy, os, sys
ART, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
os.makedirs(OUT, exist_ok=True)

CAST = {'gambler': 'Male_Adult_03', 'widow': 'Business_Female_03', 'kid': 'Male_Adult_20', 'player': 'Business_Male_01'}
SHAPES = '''AK_01_BrowDownLeft AK_02_BrowDownRight AK_03_BrowInnerUp AK_04_BrowOuterUpLeft AK_05_BrowOuterUpRight
AK_07_CheekSquintLeft AK_08_CheekSquintRight AK_09_EyeBlinkLeft AK_10_EyeBlinkRight AK_19_EyeSquintLeft AK_20_EyeSquintRight
AK_21_EyeWideLeft AK_22_EyeWideRight AK_25_JawOpen AK_27_MouthClose AK_30_MouthFrownLeft AK_31_MouthFrownRight
AK_36_MouthPressLeft AK_37_MouthPressRight AK_38_MouthPucker AK_40_MouthRollLower AK_41_MouthRollUpper AK_42_MouthShrugLower
AK_44_MouthSmileLeft AK_45_MouthSmileRight AK_46_MouthStretchLeft AK_47_MouthStretchRight AK_50_NoseSneerLeft AK_51_NoseSneerRight
AA_VI_01_PP AA_VI_02_FF AA_VI_10_aa AA_VI_11_E AA_VI_13_O AA_VI_14_U'''.split()

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def texture(nodes, path, data):
    node = nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(path)
    if data:
        node.image.colorspace_settings.name = 'Non-Color'
    return node

def material(mat, role):
    part = mat.name.split('_')[1].split('.')[0]
    mat.name = part
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    nodes.clear()
    out = nodes.new('ShaderNodeOutputMaterial')
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    links.new(bsdf.outputs[0], out.inputs[0])
    folder = f'{ART}/tex/{role}/'
    color = texture(nodes, folder + part + '_color.png', False)
    links.new(color.outputs['Color'], bsdf.inputs['Base Color'])
    if part == 'opacity':
        links.new(color.outputs['Alpha'], bsdf.inputs['Alpha'])
        bsdf.inputs['Roughness'].default_value = .6
        return
    normal = nodes.new('ShaderNodeNormalMap')
    links.new(texture(nodes, folder + part + '_normal.png', True).outputs['Color'], normal.inputs['Color'])
    links.new(normal.outputs[0], bsdf.inputs['Normal'])
    split = nodes.new('ShaderNodeSeparateColor')
    links.new(texture(nodes, folder + part + '_rough.png', True).outputs['Color'], split.inputs[0])
    links.new(split.outputs['Green'], bsdf.inputs['Roughness'])
    links.new(split.outputs['Blue'], bsdf.inputs['Metallic'])

for role, folder in CAST.items():
    reset()
    bpy.ops.import_scene.fbx(filepath=f'{ART}/rb/{folder}/{folder}_facial.fbx')
    mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
    keys = mesh.data.shape_keys
    for block in list(keys.key_blocks)[1:]:
        if role == 'player' or block.name not in SHAPES:
            mesh.shape_key_remove(block)
        else:
            block.value = 0
    mesh.name = role
    for mat in mesh.data.materials:
        material(mat, role)
    for poly in mesh.data.polygons:
        poly.use_smooth = True
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{role}.glb', export_format='GLB', export_animations=False,
        export_morph=role != 'player', export_morph_normal=False, export_try_sparse_sk=True, export_image_format='WEBP',
        export_image_quality=88, export_yup=True, export_skins=True)

CLIPS = {'m_neutral': 'm_sit_table_idle_neutral_01', 'm_nervous': 'm_sit_table_idle_nervous_01',
         'm_relaxed': 'm_sit_table_idle_relaxed_01', 'f_neutral': 'f_sit_table_idle_neutral_01'}
for name, source in CLIPS.items():
    reset()
    bpy.ops.import_scene.fbx(filepath=f'{ART}/rb/anim/{source}.max.fbx')
    arm = bpy.data.objects['Bip01']
    action = arm.animation_data.action
    end = int(action.frame_range[1])
    for obj in list(bpy.data.objects):
        if obj != arm:
            bpy.data.objects.remove(obj)
    for other in list(bpy.data.actions):
        if other != action:
            bpy.data.actions.remove(other)
    action.name = name
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='EDIT')
    face = ('Eye', 'Jaw', 'Lip', 'lip', 'Mouth', 'Masseter', 'Caninus', 'Cheek', 'Nose', 'Tongue', 'Nub')
    for bone in list(arm.data.edit_bones):
        if any(word in bone.name for word in face):
            arm.data.edit_bones.remove(bone)
    bpy.ops.object.mode_set(mode='OBJECT')
    scene = bpy.context.scene
    print('CLIP', name, end, scene.render.fps)
    scene.frame_start, scene.frame_end = 1, end
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', export_animations=True,
        export_animation_mode='ACTIVE_ACTIONS', export_frame_step=3, export_force_sampling=True, export_optimize_animation_size=True,
        export_yup=True, export_skins=True)
