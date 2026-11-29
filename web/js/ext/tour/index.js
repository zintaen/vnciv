// "Bay qua Việt Nam / Fly over Vietnam" is a journey now (phase J: ext/story/journeys.js plays it, the stops still come
// from ./stops.js, read from the data at runtime). This keeps the old handle (no visible caller since 2026-11-30: the
// journeys library's card is the flight's one opener): app.tour.start() opens the journey; the old link tour=1 is
// redirected by ext/story/journeys.js.
export function install(app) {
  const J = () => app.journeys;
  app.tour = {
    start: () => J()?.open("fly"),
    stop: () => { if (J()?.current?.id === "fly") J().close(); },
    get active() { return J()?.current?.id === "fly"; },
    get index() { return J()?.current?.id === "fly" ? J().shot : -1; },
    get stops() { return J()?.byId("fly")?.shots || null; },
    next: () => J()?.next(),
  };
}
