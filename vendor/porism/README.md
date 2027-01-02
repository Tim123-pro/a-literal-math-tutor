# porism

[porism](https://github.com/AndreiCiubara/porism) by Andrei Vasile Ciubara, MIT licence (`LICENSE`): a prover for olympiad geometry in C.

- `engine/`: porism's own files, unchanged, from commit `41196d0b556b117d17f7b6de8edb2351f973abd3` (28 Dec 2026). Only what a proof needs: `definitions.inc` comes from `src/porism/`, the rest from `engine/`. Left out: `api.c`, `board.c`, `discover.c`, `explore.c`.
- `app.c`: ours. It hands the engine our givens and our picture as they stand, instead of a figure rewritten as constructions.
- `../../porism/porism.wasm`: the result, which the page loads. Build it again with `pip install ziglang==0.17.1` and `python3 tools/build_porism.py` (`--check` compares). sha256:

    4181ac97e89dd2f5183a44ca90cfdade52ea27f711351388ad675867e80e39fd  porism/porism.wasm

The worker that runs it and checks every proof is `src/worker/porism-worker.js`; its checker is a port of porism's `src/porism/check.py`.

sha256 of the files from porism:

    bbf21bf3b7eda44d14072b4b4be01c0d3281f88a1d653d1edf59262306196058  engine/definitions.inc
    a7c772e22e86e4226f2981efd0a7808f3b5e0e23327c5f0fa29a102ce20aea24  engine/field.h
    58b6c1cf97e3732620d2ec2fd07cefb3c44f8f3dadb12f4412ec2630f7d92fb3  engine/figure.c
    2fd3a0f2aff30f21d9e2f282d749ed5f0f50271cc5e219508195d29803a71d8e  engine/porism.h
    6de85aea705881256c5ed54f8f527654a928020f0941acbd4c89f2a864e72b5e  engine/problem.c
    14693ded6918c3eec309ec68052ed2df85fa13bf2a23f7f187afb99668724879  engine/proof.c
    4852d0b1114bf72f4adf6f97a7d318f607cfb0e6f3a727b940b029d160b09fde  engine/rules.c
    434ce1398a85533bbdbd94f57b2489fe353849081093af8523c5654aa3363af4  engine/search.c
    b86c49ce60e2449a97a5c5179037bae37408d42972d204b457413bd168bc5921  engine/sketch.c
    d46d179966c70ba926da514afcc4b26ea496eb534bcbe95690f788a7eda9304d  engine/sketch.h
    f035016c921dc03b356f57062d972ae8006f151057d8ad08b51ef69943f21a19  engine/system.c
    aabd77bf3b4675ebd80c5974a13bc461a9d903a22311825ccb4309a1fa9296a5  LICENSE
