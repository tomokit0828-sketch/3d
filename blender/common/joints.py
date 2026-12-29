# The endoskeleton's articulations by part name: each joint's two members, from human anatomy (generic layout).
# Shared by blender/skeleton/joint_pass.py (closes and clears the joints) and blender/check/endo_audit.py (measures them).
# pairs(names) -> [(a, b, group)]: pairs that share a group are alternatives (a metatarsal meets the talus OR the
# calcaneus here, the frame having no separate midfoot bones); the joint counts as open only if every pair is open.
VS = [f'C{i}' for i in range(1, 8)] + [f'T{i}' for i in range(1, 13)] + [f'L{i}' for i in range(1, 6)]
CH = ['neckUpper', 'neckLower', 'chestUpper', 'chestLower', 'abdomenUpper']

def pairs(names):
    have = set(names); out = []
    def j(a, b, grp=None):
        if a in have and b in have: out.append((a, b, grp or (a + '|' + b)))
    for k, v in enumerate(VS):
        j(f'Vertebra_{v}', f'Disc_{v}')
        if k + 1 < len(VS): j(f'Disc_{v}', f'Vertebra_{VS[k + 1]}')
    j('Skull', 'Vertebra_C1'); j('Vertebra_L5', 'Sacrum', 'lumbosacral'); j('Vertebra_L5', 'LumbosacralBearing', 'lumbosacral');   # L5 rides on the sacrum or its bearing cap (round 13)
    j('Skull', 'Mandible')
    for sd in 'lr':
        j(f'{sd}TemporalBearing', 'Mandible'); j('Skull', f'{sd}TemporalBearing'); j('Skull', f'{sd}EyeUnit')
    for k in range(1, 13):
        for sd in 'lr':
            j(f'Vertebra_T{k}', f'Rib_{k}_{sd}')
            if k <= 7: j('Sternum', f'Rib_{k}_{sd}')
    for sd in 'lr':
        S = sd
        j('Sternum', f'{S}Clavicle'); j(f'{S}Clavicle', f'Scapula_{sd}'); j(f'Scapula_{sd}', f'{S}ShoulderBearing'); j(f'{S}ShoulderBearing', f'{S}Humerus')
        j(f'{S}Humerus', f'{S}ElbowBearing'); j(f'{S}ElbowBearing', f'{S}Ulna', S + 'ulna'); j(f'{S}Humerus', f'{S}Ulna', S + 'ulna'); j(f'{S}ElbowBearing', f'{S}Radius')
        j(f'{S}Radius', f'{S}Carpus')
        for f in ('Index', 'Mid', 'Ring', 'Pinky'):
            j(f'{S}Carpus', f'{S}{f}Metacarpal'); j(f'{S}{f}Metacarpal', f'{S}{f}Phalanx1'); j(f'{S}{f}Phalanx1', f'{S}{f}Phalanx2'); j(f'{S}{f}Phalanx2', f'{S}{f}Phalanx3')
        j(f'{S}Carpus', f'{S}ThumbBone1'); j(f'{S}ThumbBone1', f'{S}ThumbBone2'); j(f'{S}ThumbBone2', f'{S}ThumbBone3')
        j('Sacrum', f'HipBone_{sd}'); j(f'HipBone_{sd}', f'Acetabulum_{sd}'); j(f'Acetabulum_{sd}', f'{S}FemoralNeck'); j(f'{S}FemoralNeck', f'{S}Femur')
        j(f'{S}Femur', f'{S}KneeBearing'); j(f'{S}KneeBearing', f'{S}Tibia'); j(f'{S}Femur', f'{S}Patella', S + 'patella'); j(f'{S}KneeBearing', f'{S}Patella', S + 'patella');   # round 14: the patella rides the knee ball
        j(f'{S}Tibia', f'{S}Fibula')
        j(f'{S}Tibia', f'{S}Talus'); j(f'{S}Talus', f'{S}Calcaneus')
        for k in range(1, 6):
            j(f'{S}Talus', f'{S}Metatarsal{k}', f'{S}mt{k}'); j(f'{S}Calcaneus', f'{S}Metatarsal{k}', f'{S}mt{k}'); j(f'{S}Metatarsal{k}', f'{S}Phalanx{k}')
    for k in range(len(CH) - 1):
        j(f'Cord_{CH[k]}', f'Cord_{CH[k + 1]}')
        for c in ('Cablered', 'Cableyel'):
            for sg in ('1', '-1'): j(f'{c}_{CH[k]}_{sg}', f'{c}_{CH[k + 1]}_{sg}')
    return out

def is_cable(n):
    return n.startswith(('Cord_', 'Cablered_', 'Cableyel_'))
