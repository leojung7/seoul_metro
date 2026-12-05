// V1.9 station-selection, hit-target, and dialog regression suite.
// Run: node tools/e2e-suite-usability.js
const { open } = require("./e2e.js");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const EVIDENCE = path.join(ROOT, "evidence");
const results = [];
fs.mkdirSync(EVIDENCE, { recursive: true });

function check(name, pass, detail = "") {
  results.push({ name, pass: !!pass, detail: String(detail).slice(0, 240) });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${String(detail).slice(0, 240)}` : ""}`);
}

async function main() {
  const desktop = await open("desktop");
  const p = desktop.page;
  try {
    const inventory = await p.evaluate(() => ({
      stations: ST.length,
      geoTargets: GL.layers.filter(x => x.kind === "cm" && x.o.className === "geo-hit-target").length,
      placed: ST.filter(s => svgPosition(s)).length,
      schematicTargets: document.querySelectorAll("#sch-hits > g[data-i]").length,
      unmatched: SVG_MATCH_AUDIT.unmatchedStations.length,
      missingLineStations: ST.filter(s => s.ln.some(g => !GS[g]?.includes(s.i))).map(s => s.ko)
    }));
    check("all stations have a Geo hit target", inventory.geoTargets === inventory.stations, `${inventory.geoTargets}/${inventory.stations}`);
    check("schematic targets cover every placed station", inventory.schematicTargets === inventory.placed, `${inventory.schematicTargets}/${inventory.placed}`);
    check("all line memberships are represented in branch ordering", inventory.missingLineStations.length === 0, inventory.missingLineStations.join(", "));
    check("unplaced schematic stations are disclosed", inventory.placed + inventory.unmatched === inventory.stations, `${inventory.placed} placed; ${inventory.unmatched} listed`);

    const geo = await p.evaluate(() => {
      tab("geo");
      $("#gl").value = "*";
      drawGeo();
      const original = window.drawGeo;
      const failed = [];
      window.drawGeo = () => {};
      try {
        for (const s of ST) {
          const point = MAP._P([s.lat, s.lng]);
          selectGeoStation({ containerPoint: { x: point[0], y: point[1] } });
          if (S.sel?.i !== s.i) failed.push(`${s.i}:${S.sel?.i ?? "none"}`);
        }
      } finally {
        window.drawGeo = original;
        drawGeo();
      }
      const targets = GL.layers.filter(x => x.kind === "cm" && x.o.className === "geo-hit-target");
      return { tested: ST.length, failed, radius: targets.every(x => x.o.radius >= 22), interactive: targets.every(x => x.o.interactive) };
    });
    check("Geo selection resolves all 654 station centers", geo.failed.length === 0, `${geo.tested - geo.failed.length}/${geo.tested}`);
    check("Geo invisible targets are at least 44 px", geo.radius && geo.interactive);

    const schematic = await p.evaluate(() => {
      tab("sch");
      fitSch();
      const original = window.drawSch;
      const placed = ST.filter(s => svgPosition(s));
      const failed = [];
      window.drawSch = () => {};
      try {
        for (const s of placed) {
          const q = svgPosition(s), w = 440, h = w * sv.clientHeight / sv.clientWidth;
          VB = [q.x - w / 2, q.y - h / 2, w, h];
          vb();
          S.sel = null;
          const r = sv.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
          if (S.sel?.i !== s.i) failed.push(`${s.i}:${S.sel?.i ?? "none"}`);
        }
      } finally {
        window.drawSch = original;
        fitSch();
      }
      const target = document.querySelector("#sch-hits .sch-hit-target");
      return {
        tested: placed.length,
        failed,
        pointerEvents: target && getComputedStyle(target).pointerEvents,
        radiusPx: target && target.getBoundingClientRect().width / 2
      };
    });
    check("schematic selection resolves all positioned station centers", schematic.failed.length === 0, `${schematic.tested - schematic.failed.length}/${schematic.tested}`);
    check("schematic target is 44 px and hit-testable", schematic.pointerEvents === "fill" && schematic.radiusPx >= 21.5, `${schematic.radiusPx}px; ${schematic.pointerEvents}`);
    await p.screenshot({ path: path.join(EVIDENCE, "v19-schematic-desktop.png") });

    const schematicLanguages = await p.evaluate(() => {
      const original = S.svgLang, checked = [];
      for (const language of ["en", "ko"]) {
        if (S.svgLang !== language) $("#sch-lang").click();
        tab("sch");
        fitSch();
        const s = ST.find(x => x.ko === "강남"), q = svgPosition(s), w = 440, h = w * sv.clientHeight / sv.clientWidth;
        VB = [q.x - w / 2, q.y - h / 2, w, h];
        vb();
        S.sel = null;
        const r = sv.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
        checked.push({ language, active: S.svgLang, targets: document.querySelectorAll("#sch-hits > g[data-i]").length, selected: S.sel?.i === s.i });
      }
      if (S.svgLang !== original) $("#sch-lang").click();
      fitSch();
      return checked;
    });
    check("English and Korean schematics both select stations", schematicLanguages.every(x => x.active === x.language && x.targets === schematic.tested && x.selected), JSON.stringify(schematicLanguages));

    const picker = await p.evaluate(() => {
      const original = window.doRoute;
      const failed = [];
      window.doRoute = () => {};
      try {
        for (const target of ["ra", "rb"]) {
          $("#picker-modal").hidden = false;
          for (const s of ST) {
            pkTarget = target;
            pkLine = s.ln[0];
            setPickerMode("line");
            const row = $(`#pk-list [data-i="${s.i}"]`);
            if (!row) { failed.push(`${target}:${s.i}:missing`); continue; }
            const expected = row.dataset.name;
            row.click();
            if ($("#" + target).value !== expected || resolveStation(expected)?.i !== s.i) failed.push(`${target}:${s.i}:resolve`);
          }
        }
      } finally {
        window.doRoute = original;
        $("#picker-modal").hidden = true;
      }
      return { tested: ST.length * 2, failed };
    });
    check("origin and destination picker select every station", picker.failed.length === 0, `${picker.tested - picker.failed.length}/${picker.tested}`);

    const coverage = await p.evaluate(() => {
      renderCoverage();
      const original = window.drawGeo;
      const failed = [];
      window.drawGeo = () => {};
      try {
        for (const s of SVG_MATCH_AUDIT.unmatchedStations) {
          covModal.hidden = false;
          const row = $(`#cov-body [data-cov="${s.id}"]`);
          if (!row) { failed.push(`${s.id}:missing`); continue; }
          covModal.hidden = false;
          row.click();
          if (S.sel?.i !== s.id || S.tab !== "geo") failed.push(`${s.id}:${S.sel?.i ?? "none"}`);
        }
      } finally {
        window.drawGeo = original;
        covModal.hidden = true;
        drawGeo();
      }
      return { tested: SVG_MATCH_AUDIT.unmatchedStations.length, failed };
    });
    check("coverage links reach every unplaced station on Geo map", coverage.failed.length === 0, `${coverage.tested - coverage.failed.length}/${coverage.tested}`);

    const desktopModal = await p.evaluate(() => {
      tab("route");
      openStationPicker("ra");
      setPickerMode("line");
      const card = $(".picker-card").getBoundingClientRect(), list = $("#pk-list");
      list.scrollTop = list.scrollHeight;
      return {
        inside: card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight,
        scrolls: list.scrollHeight > list.clientHeight && list.scrollTop > 0
      };
    });
    check("desktop picker fits and its station list scrolls", desktopModal.inside && desktopModal.scrolls, JSON.stringify(desktopModal));
    await p.keyboard.press("Escape");

    const overlays = await p.evaluate(() => {
      tab("route");
      $("#ra").value = "서울역";
      $("#rb").value = "강남";
      doRoute();
      const result = $("#rres [data-route-geo='0']");
      if (!result) return { found: false };
      showRouteOnMap(0, "geo");
      drawGeo();
      return {
        found: true,
        route: !!S.route,
        lines: GL.layers.filter(x => x.kind === "poly").every(x => x.o.interactive === false),
        pins: GL.layers.filter(x => x.kind === "mk").every(x => x.o.interactive === false)
      };
    });
    check("route overlays and pins remain non-interactive", overlays.found && overlays.route && overlays.lines && overlays.pins, JSON.stringify(overlays));
    await p.screenshot({ path: path.join(EVIDENCE, "v19-route-overlay-desktop.png") });
    check("desktop has no browser errors", desktop.errors.length === 0, desktop.errors.join(" | "));
  } finally {
    await desktop.close();
  }

  const mobile = await open("iphone");
  const m = mobile.page;
  try {
    for (const [width, height, label] of [[390, 844, "iPhone portrait"], [844, 390, "iPhone landscape"], [412, 915, "Android portrait"], [915, 412, "Android landscape"]]) {
      await m.setViewportSize({ width, height });
      const modal = await m.evaluate(() => {
        tab("route");
        openStationPicker("ra");
        setPickerMode("line");
        const card = $(".picker-card").getBoundingClientRect(), list = $("#pk-list");
        list.scrollTop = list.scrollHeight;
        return {
          inside: card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight,
          scrolls: list.scrollHeight > list.clientHeight && list.scrollTop > 0,
          rowHeight: $("#pk-list .pk-row")?.getBoundingClientRect().height || 0
        };
      });
      check(`${label}: picker fits, scrolls, and rows are tappable`, modal.inside && modal.scrolls && modal.rowHeight >= 44, JSON.stringify(modal));
      if (label === "iPhone landscape") await m.screenshot({ path: path.join(EVIDENCE, "v19-picker-landscape.png") });
      await m.keyboard.press("Escape");

      const cov = await m.evaluate(() => {
        tab("sch");
        renderCoverage();
        openModal(covModal, "#cov-close");
        const card = $(".coverage-card").getBoundingClientRect(), body = $("#cov-body");
        body.scrollTop = body.scrollHeight;
        return {
          inside: card.left >= 0 && card.top >= 0 && card.right <= innerWidth && card.bottom <= innerHeight,
          scrolls: body.scrollHeight > body.clientHeight && body.scrollTop > 0,
          rowHeight: $("#cov-body [data-cov]")?.getBoundingClientRect().height || 0
        };
      });
      check(`${label}: coverage dialog fits, scrolls, and rows are tappable`, cov.inside && cov.scrolls && cov.rowHeight >= 44, JSON.stringify(cov));
      if (label === "Android landscape") await m.screenshot({ path: path.join(EVIDENCE, "v19-coverage-landscape.png") });
      await m.keyboard.press("Escape");
    }

    await m.setViewportSize({ width: 390, height: 844 });
    const touch = await m.evaluate(() => {
      tab("geo");
      const s = ST.find(x => x.ko === "강남");
      MAP.setView([s.lat, s.lng], 18);
      S.sel = null;
      setSheet(null);
      const r = MAP.getContainer().getBoundingClientRect(), q = MAP._P([s.lat, s.lng]);
      return { id: s.i, x: r.left + q[0] + 20, y: r.top + q[1] };
    });
    await m.touchscreen.tap(touch.x, touch.y);
    check("real mobile tap selects a Geo station through the 44 px target", await m.evaluate(i => S.sel?.i === i, touch.id));

    const schematicTap = await m.evaluate(() => {
      tab("sch");
      const s = ST.find(x => x.ko === "강남"), q = svgPosition(s);
      const w = 440, h = w * sv.clientHeight / sv.clientWidth;
      VB = [q.x - w / 2, q.y - h / 2, w, h];
      vb();
      S.sel = null;
      setSheet(null);
      const r = sv.getBoundingClientRect();
      return { id: s.i, x: r.left + r.width / 2 + 20, y: r.top + r.height / 2 };
    });
    await m.touchscreen.tap(schematicTap.x, schematicTap.y);
    check("real mobile tap selects a schematic station through the 44 px target", await m.evaluate(i => S.sel?.i === i, schematicTap.id));
    await m.screenshot({ path: path.join(EVIDENCE, "v19-map-mobile.png") });

    const search = await m.evaluate(() => {
      document.querySelectorAll(".modal").forEach(modal => { modal.hidden = true; });
      $("#mobile-search").focus();
      openModal($("#search-modal"), "#mobile-q");
      $("#mobile-q").value = "a";
      $("#mobile-q").dispatchEvent(new Event("input", { bubbles: true }));
      const card = $(".search-card"), box = card.getBoundingClientRect();
      return {
        bounds: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
        scrolls: card.scrollHeight > card.clientHeight,
        rowHeight: $("#mobile-search-results [data-station]")?.getBoundingClientRect().height || 0,
        results: $("#mobile-search-results").querySelectorAll("[data-station]").length
      };
    });
    check("mobile search dialog fits, scrolls, and rows are tappable", search.bounds && search.scrolls && search.rowHeight >= 44 && search.results > 0, JSON.stringify(search));
    await m.screenshot({ path: path.join(EVIDENCE, "v19-search-mobile.png") });
    await m.evaluate(() => $("#search-close").focus());
    await m.keyboard.press("Shift+Tab");
    const focusTrapped = await m.evaluate(() => $("#search-modal").contains(document.activeElement));
    await m.keyboard.press("Escape");
    const searchClosed = await m.evaluate(() => $("#search-modal").hidden && document.activeElement === $("#mobile-search"));
    check("mobile search keeps keyboard focus inside and Escape restores focus", focusTrapped && searchClosed, `trapped=${focusTrapped}; closed=${searchClosed}`);

    check("mobile has no browser errors", mobile.errors.length === 0, mobile.errors.join(" | "));
  } finally {
    await mobile.close();
  }

  const failed = results.filter(x => !x.pass).length;
  console.log(`\nV1.9 USABILITY TOTAL ${results.length}  PASS ${results.length - failed}  FAIL ${failed}`);
  process.exitCode = failed ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
