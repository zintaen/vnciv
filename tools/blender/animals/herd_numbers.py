"""Cattle, goats and pigs in numbers: where the joints sit in the finished scan (metres, feet at 0, the middle of the length at 0), how they go, graze, lie
and get up. See four.py for what each means, dog_numbers.py for the first of them."""
import gaits

def gaits_of(H):
    """Its species' gaits (gaits.py) on its own joints"""
    J = H["joints"]
    return gaits.gaits(H["species"], [0, 0, 0, 0, 0] if H["tail"][0] >= 0 else [-6, -4, 0, 0, 0], J["scapula_L"][2] - J["pelvis"][2])


CLIPS = ["idle", "walk", "trot", "run", "limp", "graze", "lie", "ruminate", "sleep", "rise", "struck", "poo"]

COW = dict(
    src="cow_yellow", species="cow", length=1.85, kg=300., moves="cattle", clips=[*CLIPS, "swish"],
    joints={
        "root": (0, 0, 0), "pelvis": (0, 1.02, -.60), "spine1": (0, 1.04, -.40), "spine2": (0, 1.02, -.14), "chest": (0, .98, .08), "belly": (0, .68, -.14),
        "neck1": (0, .90, .27), "neck2": (0, .95, .43), "head": (0, 1.01, .60), "jaw": (0, .92, .665), "ear_L": (.095, 1.085, .605), "lid_L": (.0808, 1.022, .718),
        "tail1": (0, 1.12, -.865), "tail2": (0, .98, -.882), "tail3": (0, .82, -.882), "tail4": (0, .64, -.882), "tail5": (0, .46, -.882),
        "scapula_L": (.075, 1.08, .17), "humerus_L": (.125, .74, .32), "radius_L": (.125, .60, .165), "fpaw_L": (.103, .315, .195), "ftoe_L": (.103, .085, .185),
        "femur_L": (.115, .90, -.66), "tibia_L": (.135, .64, -.55), "hpaw_L": (.105, .42, -.775), "htoe_L": (.103, .085, -.765),
    },
    tail_tip=(0, .19, -.875), muzzle=(0, .84, .90), hoof=(.06, .148, .01), sole=(.055, .0), wrist=(.065, .055), tail=(9, 14, 18, 14, 8),
    head=dict(at=(0, .90, .70), look=(0, -.42, .91), soft=(-.10, .04), low=(.735, .80)), mouth=((.79, .85), (.91, .80), .70),
    ear=((.15, 1.075, .600), (.085, .055, .060), .085, .125), eye=dict(r=.0205, deep=.55, iris=(46, 30, 20), lid=(150, 96, 52), slit=(0, -.12, .99), pupil=2.),
    fur=dict(body=.006, ear=.012, tuft=.026), horn=((.075, 1.14, .645), (.135, 1.23, .648), .030),
    poses=dict(
        lie=dict(hip=(.558, -.62), pitch=1.5, spine=[0, 0, 0], neck=(8, 6, -12), ball=(.075, -.34), lean=84, wide=2.2, out=38, fball=(.055, .13), flean=-86, fwide=1.0, fout=10, tail=[0, 0, 0, 0, 0], tailside=6),
        side=dict(x=-.02, h=.285, spine=[0, 0, 0], bend=[0, 0, 0], neck=[[-6, -11, 0], [-4, -10, 0]], head=[-4, 7, 0], ear=(0, 62, 0),
                  fL=(-.05, .20, .34, 20, -20, 0), fR=(-.215, .16, .40, 25, -20, 0), hL=(-.05, .20, -.60, 25, -20, 0), hR=(-.215, .15, -.70, 20, -20, 0), tail=[0, 0, 0, 0, 0], tailside=0),
        rise=dict(first="h", hip=(.94, -.60), pitch=-11, spine=[-3, -3, 0], neck=(18, 12, -8), knee=.12, tail=[0, 0, 0, 0, 0], lift=.09, roll=.06),
        struck=dict(x=-.12, low=-.10, roll=20, step=-.12, roll_lift=.06),
        poo=dict(drop=-.045, pitch=5, spine=[-4, -4, -3], neck=(3, 2, 0), feet=-.05, wide=1.25, tail=[22, 12, -6, -14, -8]),
        graze=dict(drop=-.05, pitch=-4, spine=[-3, -4, -5], share=.55, face=-54, mouth=.10, step=.12)))

GOAT = dict(
    src="goat", species="goat", length=1.02, kg=35., moves="caprine", clips=[*CLIPS, "rear"],
    joints={
        "root": (0, 0, 0), "pelvis": (0, .53, -.27), "spine1": (0, .54, -.17), "spine2": (0, .53, -.06), "chest": (0, .515, .04), "belly": (0, .38, -.06),
        "neck1": (0, .485, .155), "neck2": (0, .55, .245), "head": (0, .60, .335), "jaw": (0, .56, .365), "ear_L": (.050, .655, .352), "lid_L": (.0537, .616, .408),
        "tail1": (0, .53, -.415), "tail2": (0, .508, -.436), "tail3": (0, .488, -.456), "tail4": (0, .468, -.474), "tail5": (0, .448, -.486),
        "scapula_L": (.036, .56, .095), "humerus_L": (.062, .390, .160), "radius_L": (.063, .305, .080), "fpaw_L": (.062, .163, .116), "ftoe_L": (.062, .046, .118),
        "femur_L": (.052, .49, -.325), "tibia_L": (.068, .335, -.275), "hpaw_L": (.063, .215, -.415), "htoe_L": (.063, .046, -.405),
    },
    tail_tip=(0, .425, -.500), muzzle=(0, .505, .50), hoof=(.026, .060, .008), sole=(.026, .0), wrist=(.030, .026), tail=(-20, -14, 0, 0, 0),
    head=dict(at=(0, .57, .40), look=(0, -.45, .89), soft=(-.055, .015), low=(.0, .0)), mouth=((.44, .525), (.50, .505), .385),
    ear=((.092, .656, .356), (.058, .044, .044), .050, .068), eye=dict(r=.0125, deep=.55, iris=(132, 98, 50), lid=(70, 44, 30), slit=(0, -.25, .97), pupil=2.6),
    fur=dict(body=.012, ear=.004, tuft=.014), horn=((.03, .685, .39), (.075, .715, .29), .030),
    poses=dict(
        lie=dict(hip=(.272, -.28), pitch=3, spine=[0, 0, 0], neck=(6, 6, -8), ball=(.036, -.13), lean=84, wide=2.7, out=46, fball=(.028, .055), flean=-86, fwide=1.0, fout=8, tail=[-10, 0, 0, 0, 0], tailside=0),
        side=dict(x=-.02, h=.155, spine=[0, 0, 0], bend=[0, 0, 0], neck=[[-6, -9, 0], [-4, -7, 0]], head=[-4, 8, 0], ear=(0, 62, 0),
                  fL=(-.02, .10, .20, 20, -20, 0), fR=(-.120, .08, .23, 25, -20, 0), hL=(-.02, .10, -.30, 25, -20, 0), hR=(-.120, .08, -.36, 20, -20, 0), tail=[-10, 0, 0, 0, 0], tailside=0),
        rise=dict(first="h", hip=(.49, -.27), pitch=-11, spine=[-3, -3, 0], neck=(16, 12, -6), knee=.055, tail=[0, 0, 0, 0, 0], lift=.05, roll=.04),
        struck=dict(x=-.07, low=-.06, roll=22, step=-.07, roll_lift=.04),
        rear=dict(drop=-.015, fwd=-.03, pitch=54, spine=[4, 4, 3], neck=(8, 6, -30), paw=(.20, .22), lean=-70),
        poo=dict(drop=-.030, pitch=9, spine=[-5, -5, -4], neck=(2, 2, 0), feet=-.02, wide=1.2, tail=[26, 6, 0, 0, 0]),
        graze=dict(drop=-.025, pitch=-4, spine=[-3, -4, -5], share=.55, face=-50, mouth=.045, step=.07)))

PIG = dict(
    src="pig", species="pig", length=1.15, kg=90., moves="swine", clips=[c for c in CLIPS if c != "ruminate"],
    joints={
        "root": (0, 0, 0), "pelvis": (0, .57, -.33), "spine1": (0, .59, -.22), "spine2": (0, .58, -.07), "chest": (0, .56, .06), "belly": (0, .40, -.07),
        "neck1": (0, .525, .185), "neck2": (0, .535, .265), "head": (0, .55, .345), "jaw": (0, .485, .385), "ear_L": (.078, .635, .385), "lid_L": (.0653, .573, .418),
        "tail1": (0, .595, -.515), "tail2": (0, .60, -.545), "tail3": (0, .53, -.560), "tail4": (0, .47, -.565), "tail5": (0, .41, -.562),
        "scapula_L": (.065, .60, .145), "humerus_L": (.095, .405, .205), "radius_L": (.093, .315, .120), "fpaw_L": (.082, .175, .150), "ftoe_L": (.082, .052, .165),
        "femur_L": (.085, .50, -.375), "tibia_L": (.100, .345, -.310), "hpaw_L": (.084, .215, -.450), "htoe_L": (.083, .052, -.430),
    },
    tail_tip=(0, .35, -.560), muzzle=(0, .475, .555), hoof=(.037, .067, .005), sole=(.030, .0), wrist=(.036, .030), tail=(0, 0, 0, 0, 0),
    head=dict(at=(0, .54, .43), look=(0, -.20, .98), soft=(-.075, .01), low=(.0, .0)), mouth=((.46, .478), (.545, .468), .40),
    ear=((.115, .66, .385), (.055, .100, .050), .070, .098), eye=dict(r=.0095, deep=.62, iris=(60, 40, 28), lid=(206, 156, 146), slit=(0, -.15, .98), pupil=0.),
    poses=dict(
        lie=dict(hip=(.302, -.34), pitch=0, spine=[0, 0, 0], neck=(4, 2, -4), ball=(.040, -.20), lean=84, wide=2.0, out=42, fball=(.034, .075), flean=-86, fwide=1.25, fout=14, tail=[0, 0, 0, 0, 0], tailside=0),
        side=dict(x=-.02, h=.185, spine=[0, 0, 0], bend=[0, 0, 0], neck=[[-2, -8, 0], [-2, -8, 0]], head=[-2, 4, 0], ear=(0, 50, 0),
                  fL=(-.02, .13, .22, 20, -20, 0), fR=(-.150, .11, .26, 25, -20, 0), hL=(-.02, .13, -.32, 25, -20, 0), hR=(-.150, .11, -.38, 20, -20, 0), tail=[0, 0, 0, 0, 0], tailside=0),
        rise=dict(hip=(.36, -.34), pitch=14, spine=[2, 0, 0], tail=[0, 0, 0, 0, 0], lift=.04, roll=.04),
        struck=dict(x=-.07, low=-.05, roll=20, step=-.06, roll_lift=.04),
        poo=dict(drop=-.035, pitch=8, spine=[-5, -5, -4], neck=(-2, -2, 4), feet=-.02, wide=1.15, tail=[14, 8, 0, 0, 0]),
        graze=dict(drop=-.04, pitch=-6, spine=[-4, -5, -5], share=.5, face=-16, mouth=.04, step=.05)))

BUFFALO = dict(
    src="buffalo_skin", species="buffalo", straight=True, gain=(.44, .455, .49), dark=.42, length=2.45, kg=400., moves="bubaline", clips=[*CLIPS, "swish", "wallow"],
    joints={
        "root": (0, 0, 0), "pelvis": (0, 1.05, -.72), "spine1": (0, 1.08, -.48), "spine2": (0, 1.06, -.16), "chest": (0, 1.02, .10), "belly": (0, .68, -.18),
        "neck1": (0, .95, .36), "neck2": (0, .99, .53), "head": (0, 1.05, .70), "jaw": (0, .92, .84), "ear_L": (.165, 1.10, .72), "lid_L": (.125, 1.122, .905),
        "tail1": (0, 1.07, -1.02), "tail2": (0, 1.0, -1.085), "tail3": (0, .86, -1.11), "tail4": (.01, .72, -1.135), "tail5": (.015, .59, -1.155),
        "scapula_L": (.10, 1.12, .20), "humerus_L": (.165, .76, .355), "radius_L": (.175, .60, .19), "fpaw_L": (.185, .345, .235), "ftoe_L": (.19, .095, .24),
        "femur_L": (.14, .92, -.77), "tibia_L": (.175, .64, -.66), "hpaw_L": (.175, .43, -.925), "htoe_L": (.19, .095, -.86),
    },
    tail_tip=(.035, .46, -1.17), muzzle=(0, .88, 1.20), hoof=(.10, .175, .03), sole=(.062, .0), wrist=(.075, .062), tail=(0, 0, 0, 0, 0),
    head=dict(at=(0, .99, .94), look=(0, -.27, .96), soft=(-.10, .05), low=(.0, .0)), mouth=((1.06, .838), (1.20, .845), .92),
    ear=((.30, 1.08, .72), (.17, .080, .090), .16, .20), eye=dict(r=.0215, deep=.55, iris=(40, 28, 20), lid=(80, 74, 70), slit=(0, -.05, .99), pupil=2.),
    fur=dict(body=.004, ear=.014, tuft=.022), horn=((.17, 1.21, .76), (.33, 1.20, .68), (.46, 1.25, .52), (.47, 1.43, .40), .075),
    poses=dict(
        lie=dict(hip=(.599, -.74), pitch=0, spine=[0, 0, 0], neck=(4, 2, -6), ball=(.085, -.42), lean=84, wide=1.9, out=36, fball=(.062, .12), flean=-86, fwide=1.0, fout=10, tail=[0, 0, 0, 0, 0], tailside=6),
        side=dict(x=-.02, h=.335, spine=[0, 0, 0], bend=[0, 0, 0], neck=[[-4, 0, -14], [-3, 2, -16]], head=[-3, 2, -20], ear=(0, 40, 0),
                  fL=(-.05, .24, .42, 20, -20, 0), fR=(-.245, .19, .48, 25, -20, 0), hL=(-.05, .24, -.72, 25, -20, 0), hR=(-.245, .18, -.82, 20, -20, 0), tail=[0, 0, 0, 0, 0], tailside=0),
        rise=dict(first="h", hip=(.97, -.72), pitch=-11, spine=[-3, -3, 0], neck=(14, 10, -6), knee=.12, tail=[0, 0, 0, 0, 0], lift=.09, roll=.06),
        struck=dict(x=-.12, low=-.10, roll=20, step=-.12, roll_lift=.06),
        poo=dict(drop=-.05, pitch=5, spine=[-4, -4, -3], neck=(-2, -2, 2), feet=-.05, wide=1.2, tail=[40, 14, -16, -26, -14]),
        graze=dict(drop=-.05, pitch=-4, spine=[-3, -4, -5], share=.55, face=-34, mouth=.09, step=.13)))

HERD = dict(cow_yellow=COW, goat=GOAT, pig=PIG, buffalo=BUFFALO)
