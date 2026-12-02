// The USGS place of a quake ("73 km NNW of Phôngsali, Laos") in the page's language: in Vietnamese the distance, the
// compass direction and "of" are translated ("73 km phía bắc tây bắc Phôngsali, Laos"); anything else is kept as given.
const DIR = { N: "bắc", S: "nam", E: "đông", W: "tây" };
// (Vietnamese names the east or west first: NW "tây bắc"; a three-letter point is its main one, then the two-letter one:
// NNW "bắc tây bắc", ESE "đông đông nam")
const two = (d) => (d.length === 1 ? DIR[d] : `${DIR[d[1]]} ${DIR[d[0]]}`);
const dirVi = (d) => (d.length === 3 ? `${DIR[d[0]]} ${two(d.slice(1))}` : two(d));

/** place: a USGS place string; vi: the page is Vietnamese → the place to show. */
export function quakePlace(place, vi) {
  const m = vi && /^(\d+(?:\.\d+)?) km ([NSEW]{1,3}) of (.+)$/.exec(String(place || "").trim());
  if (!m) return place || "";
  return `${m[1].replace(".", ",")} km phía ${dirVi(m[2])} ${m[3]}`;
}
