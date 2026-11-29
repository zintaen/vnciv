Licence texts of third-party assets used in this folder (one file per source).

* makehuman-CC0-1.0.md: MakeHuman 1.x base mesh, macro/face targets, default skeleton joints and skin weights, low-poly
  eyes (github.com/makehumancommunity/makehuman, makehuman/data, commit a8bc2d54ff0ac92e78ff71431b1023eda42bf482),
  released as CC0 1.0 in 2020 by Data Collection AB, Joel Palmius and Jonas Hauquier. Used by
  tools/blender/humans.py for the bodies in chars/people.glb.gz (see ../chars/CHARS.md). No other third-party asset.

  Only MakeHuman's DATA (CC0) is used. MakeHuman's code (AGPL) is not shipped, run or copied: tools/blender/mh.py
  parses the data files (OBJ, .target, .mhskel, .mhw, .mhclo) itself and blends the targets with its own code. The
  blending is plain multilinear morph-target interpolation: each macro factor value in 0..1 is split linearly between
  its two nearest named endpoints (the knots the data's file names encode, e.g. age baby/child/young/old at
  0 / 0.1875 / 0.5 / 1), and each combined target is weighted by the product of its factors' weights
  (mh.tent() and Base.macro()); this is the standard linear blend-shape formula (e.g. Lewis et al., "Practice and
  Theory of Blendshape Facial Models", Eurographics 2014 STAR, eq. 1), not a transcription of MakeHuman's source.
