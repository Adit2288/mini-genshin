# Animation attribution and build sources

The new animation curves in `src/motions.json` are derived from the **Standard** editions of Quaternius's Universal Animation Library and Universal Animation Library 2. Both official pack pages identify these animations as CC0 1.0 and allow personal, educational and commercial use:

- https://quaternius.com/packs/universalanimationlibrary.html
- https://quaternius.com/packs/universalanimationlibrary2.html
- CC0 legal text: https://creativecommons.org/publicdomain/zero/1.0/legalcode

Source files: `UAL1_Standard.glb` and `UAL2_Standard.glb`, in-place versions. Public download mirror used:
https://github.com/NafisRayan/Animate-Rigged-Humanoid-No-Blender

Retained source actions:
Idle_Loop, Walk_Loop, Jog_Fwd_Loop, Jump_Loop, Jump_Land, Sword_Attack,
Spell_Simple_Shoot, Hit_Chest, Death01, Sword_Idle (grip only), Sword_Dash,
Sword_Regular_A, Sword_Regular_B, Sword_Regular_C, OverhandThrow, Hit_Knockback.

Changes: rest-axis retargeting to normalized VRM local rotations, VRM0/VRM1 coordinate handling, sampled quaternion tracks, vertical hip motion scaled to the target proportions, in-place horizontal movement, left-hand mirroring of the throw, and sword finger-grip adaptation. Original source SHA-256 hashes are recorded in the baked JSON.

The optional bake requires Python, NumPy and SciPy:

```sh
python scripts/build_motions.py /path/to/source-glbs
```

Supplemental fall/glide poses and knight recoil keyframes are original additions under the project's MIT code license. The game needs no Blender or Python installation to play these animations.

The character models, textures, weapon models and world assets are the ones supplied in your original project archive; their existing licenses and metadata remain in place. This document describes the new animation data, not a new license for those supplied assets.
