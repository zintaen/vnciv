"""The yellow dog in numbers: where its joints sit (metres, 48 cm to the withers), how it goes, how it sits and lies. See four.py for what each means."""
HEAD = (0, .553, .300)  # between the eyes; the skull looks 14 degrees down

JOINTS = {
    "root": (0, 0, 0), "pelvis": (0, .392, -.190), "spine1": (0, .412, -.120), "spine2": (0, .408, -.030), "chest": (0, .400, .055), "belly": (0, .300, -.010),
    "neck1": (0, .425, .140), "neck2": (0, .485, .195), "head": (0, .540, .240), "jaw": (0, .541, .243),
    "ear_L": (.036, .592, .246), "lid_L": (.0295, .564, .304),
    "tail1": (0, .425, -.262), "tail2": (0, .455, -.310), "tail3": (0, .505, -.345), "tail4": (0, .560, -.345), "tail5": (0, .600, -.310),
    "scapula_L": (.040, .430, .110), "humerus_L": (.058, .346, .195), "radius_L": (.061, .249, .148), "fpaw_L": (.059, .098, .163), "ftoe_L": (.066, .026, .190),
    "femur_L": (.048, .382, -.200), "tibia_L": (.061, .249, -.165), "hpaw_L": (.067, .137, -.252), "htoe_L": (.082, .026, -.213),
}

# v: metres a second; T: seconds a stride; duty: the share of it a paw stands; phase: when each lands. Walk and trot: duty about 0.64 and 0.42 at such speeds
# (treadmill study of dogs, Scientific Reports 8, 2018); a lateral walk, a diagonal trot, a rotary gallop.
GAITS = {
    "walk": dict(v=.95, T=.62, duty=.64, phase=dict(hL=0., fL=.21, hR=.5, fR=.71), drop=-.024, bob=.006, bobat=.05, beat=2, pitch=(0., 0.), twist=4., flex=(1.5, 0.), roll=2.5, sway=.004,
                 neck=(-3, -3, 4, 1., .75), bow=(2.2, .72), tail=[-6, -4, 0, 0, 0], wag=7, lift=dict(f=.055, h=.05), lean=dict(f=(10, -46, -78), h=(12, -42, -26)), toes=dict(f=-50, h=-35), mid=dict(f=-.010, h=.010), narrow=.8),
    "trot": dict(v=2.2, T=.42, duty=.42, phase=dict(hL=0., fR=.02, hR=.5, fL=.52), drop=-.028, bob=.012, bobat=.52, beat=2, pitch=(0., 0.), twist=3., flex=(1., 0.), roll=1.5,
                 neck=(-6, -6, 10, 1.5, .1), tail=[-4, -3, 0, 0, 0], wag=5, lift=dict(f=.085, h=.075), lean=dict(f=(12, -50, -98), h=(14, -46, -30)), toes=dict(f=-55, h=-50), mid=dict(f=-.005, h=.015), narrow=.7, pant=.35),
    "run": dict(v=5.0, T=.34, duty=.25, phase=dict(hL=0., hR=.09, fR=.47, fL=.57), drop=-.050, bob=.015, bobat=.45, beat=1, pitch=(3., .42), twist=1.5, flex=(18., .97), roll=1.,
                neck=(-14, -12, 20, 1.5, .1), tail=[-22, -16, -8, 0, 0], wag=4, lift=dict(f=.12, h=.11), lean=dict(f=(14, -52, -112), h=(16, -50, -36)), toes=dict(f=-60, h=-55), mid=dict(f=.0, h=.03), narrow=.6, ears=-22, pant=.45),
    "limp": dict(v=.60, T=.80, duty=.66, duties=dict(fL=.42), phase=dict(hL=0., fL=.24, hR=.5, fR=.71), drop=-.012, bob=.004, bobat=.05, beat=2, pitch=(1.5, .3), twist=3., flex=(1., 0.), roll=3., sway=-.006,
                 neck=(-8, -4, 6, 1., .15), tail=[-24, -16, -8, 0, 0], wag=2, lift=dict(f=.05, h=.045), lame=dict(fL=1.35), lean=dict(f=(8, -42, -74), h=(10, -38, -24)), toes=dict(f=-40, h=-35), mid=dict(f=-.005, h=.010), narrow=.8, nod=8., nodat=.86, ears=-12),
}

POSES = {
    "tail": [0, 0, 0, 0, 0],
    "sit": dict(hip=(.132, -.118), pitch=33, spine=[5, 3, 0], neck=(-10, -10, -22), ball=(.026, .015), lean=80, wide=1.25, out=22, front=-.012, wrist=0, tail=[-53, -11, -1, 3, 0]),
    "lie": dict(hip=(.138, -.190), pitch=0, spine=[0, 0, 0], neck=(6, 4, -10), ball=(.026, -.060), lean=84, wide=1.45, out=30, fball=(.024, .345), flean=84, fwide=1.0, fout=4, tail=[-58, -20, -8, 0, 0], tailside=10),
    "side": dict(x=-.02, h=.099, spine=[3, 3, 3], bend=[0, 0, 0], neck=[[-14, 8, 0], [-10, 8, 0]], head=[-6, 6, 0],
                 fL=(-.040, .150, .200, 40, -45, -14), fR=(-.064, .105, .290, 30, -40, 0), hL=(-.042, .165, -.050, 50, -40, -14), hR=(-.064, .105, -.130, 40, -40, 0), tail=[-60, -22, -10, 0, 0], tailside=0),
    "rise": dict(hip=(.215, -.165), pitch=20, spine=[2, 0, 0], tail=[-45, -14, -6, 0, 0], lift=.045, roll=.045),
    "struck": dict(x=-.075, low=-.085, roll=24, step=-.07, roll_lift=.04),
    "sniff": dict(drop=-.055, fwd=.0, pitch=-6, spine=[-5, -5, -6], neck=(-38, -34, 22), tail=[-10, -6, 0, 0, 0]),
    "scratch": dict(hz=5., at=(-.012, 0, 0), pel=(-2, 6, -8), sp=[[-4, 7, 3], [-4, 7, 3], [-3, 6, 3]], nk=[[-14, 12, 8], [-8, 10, 8]], hd=[-4, 6, 20], paw=(.128, .315, .095), amp=.020, lean=118, out=40),
    "poo": dict(drop=-.150, fwd=.060, pitch=44, spine=[-19, -22, -17], neck=(8, 4, 0), feet=.085, wide=1.3, lean=30, out=16, tail=[22, 10, 0, -10, -10]),
    "pee_squat": dict(drop=-.165, fwd=.03, pitch=24, spine=[-4, -3, 0], neck=(-6, -6, -4), feet=.035, wide=1.35, lean=24, out=22, tail=[14, 6, 0, 0, 0]),
    "pee": dict(x=-.030, drop=-.012, roll=11, bend=-3, paw=(.190, .180, -.215), lean=25, out=28),
    "scrape": dict(drop=-.018, reach=.17, lift=.055),
    "clips": ["idle", "walk", "trot", "run", "limp", "sit", "lie", "sleep", "rise", "struck", "sniff", "scratch", "bark", "pant", "pee", "pee_squat", "poo", "scrape"],
    "bark": dict(neck=7, head=6),
}
