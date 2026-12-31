# Recorded human movement (web/assets/game/people/moves.bin.gz)

Read at the official pages on 2026-12-25, before any download. The raw recordings are not in this repository; what ships is
adapted: turned into this game's own skeleton, looped, levelled, and stored as joint turns (tools/people/motion.py).

| Used for | Source | Licence | Credit |
|---|---|---|---|
| standing | [100STYLE](https://www.ianxmason.com/100style/) ([Zenodo 8127870](https://zenodo.org/record/8127870)), Neutral | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | "The 100STYLE Dataset - Ian Mason"; Ian Mason, Sebastian Starke, Taku Komura, "Real-Time Style Modelling of Human Locomotion via Feature-Wise Transformations and Local Motion Phases", 2022, doi 10.1145/3522618 |
| walking, running | [Open Motion Project](https://accad.osu.edu/research/motion-lab/mocap-system-and-data), Female1, Male1, Male2 | [CC BY 3.0 Unported](https://creativecommons.org/licenses/by/3.0/) | "Open Motion Project by ACCAD/The Ohio State University" |
| getting up from the ground (rise.bin.gz, tools/people/rise.py; the roll from the back onto all fours is ours) | the same: Male1 A7 and A10, Male2 A7 (backwards) and A10 | CC BY 3.0 Unported | the same |

Not used: AIST++ (its annotations are CC BY 4.0, the dance videos they were taken from are for research only).

# Sizes of people (tools/people/measure.py, numbers only)

| Used for | Source | Licence | Credit |
|---|---|---|---|
| how girths, breadths and depths change with weight, height and age (regressions of ours; no person's record is in this repository, and origin and other personal columns are not used) | 2012 Anthropometric Survey of U.S. Army Personnel (ANSUR II), public data set | work of the U.S. Government; technical report NATICK/TR-15/007: "Approved for public release; distribution is unlimited" | Gordon et al., "2012 Anthropometric Survey of U.S. Army Personnel: Methods and Summary Statistics", U.S. Army Natick Soldier Research, Development and Engineering Center, 2014 |

# Faces (tools/people/face.py, numbers only)

| Used for | Source | Licence | Credit |
|---|---|---|---|
| mean widths, heights and girths of head and face of adults in Viet Nam (3,068 men, 4,308 women, 18-25 years; means only, no person's record) | Chu Văn Tuệ Bình, Nguyễn Đức Nghĩa, Tạp chí Nghiên cứu Y học 162(1), 2023, p. 178-185 | facts from an open-access article; no text or picture of it is used | the article |

The bends of a resting hand's fingers (twelve angles in move.js) are measured on the clip "Rest" of Handcraft, MIT License, Copyright (c) 2026 Kevin Ngo (github.com/kevintngo/handcraft); none of its files is used.

How far faces differ from that mean, the opening of the eye and the height of the head are chosen, not measured. The people of
faces.js are invented from numbers; skin, eyes and hair are drawn by the program, without any photograph.

Forms of real faces: ICT-FaceKit (Light), MIT License, Copyright (c) 2020 USC Institute for Creative Technologies
(github.com/ICT-VGL/ICT-FaceKit). faces.gz holds its mean face and 28 of its principal forms, laid on our own head's points by
tools/people/ict.py. A person of `SCANNED` (faces.js) is a blend of many forms with our mean Vietnamese head; no one's own scan is used.

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
> "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to
> the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions
> of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS
> BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
> CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

# Near people from pictures (web/assets/game/people/near-*, tools/people/near/)

| Used for | Source | Licence | Credit |
|---|---|---|---|
| the shape of heads (a shape of our own mixing, no scanned person) | GNM Head v3, Google | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) | "GNM Head", Copyright Google LLC |
| pictures of a face that nobody has, drawn over renders of our own head and laid on it | FLUX.2 [klein] 4B, Black Forest Labs | Apache 2.0 | "FLUX.2 [klein] 4B by Black Forest Labs" |
| the skin of the body | MakeHuman system assets | CC0 1.0 | none asked |
| finding eyes, nose and mouth in those pictures (a tool, not shipped) | MediaPipe Face Landmarker, Google | Apache 2.0 | "MediaPipe", Copyright Google LLC |

Hair, clothes, their patterns and pictures: own work.
