for hr, nm in [(5, "day"), (14, "night")]:
    pass
ev("__app.flyTo(4300, 4500, 0.05, 0)"); pg.wait_for_timeout(3000); pg.screenshot(path=D+"far_a.png")
ev("__app.flyTo(4300, 4500, 0.25, 0)"); pg.wait_for_timeout(3000); pg.screenshot(path=D+"far_b.png")
print(ev("JSON.stringify({s: __app.cam.scale, lp: __app.motion.lowPower})"))
