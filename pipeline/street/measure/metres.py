"""One degree in metres on the WGS84 ellipsoid, the only place where latitude and longitude become metres. A sphere is wrong here by +0.53 % north-south and -0.12 % east-west."""
import math
FRAME = "WGS84 ellipsoid, metres east and north of the first axis point"
def scale(lat):
    e2 = (2 - 1 / 298.257223563) / 298.257223563; w = math.sqrt(1 - e2 * math.sin(math.radians(lat)) ** 2); k = 6378137 * math.pi / 180
    return k / w * math.cos(math.radians(lat)), k * (1 - e2) / w ** 3  # metres per degree east, north
if __name__ == "__main__": assert [round(v, 1) for v in scale(45)] == [78846.8, 111131.8]; print(scale(10.7737))
