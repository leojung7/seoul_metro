// Verify Geo base-track de-duplication without changing route topology or overlays.
// Run: node tools/e2e-suite-geo-duplicates.js
const { open } = require("./e2e.js");

function check(name, pass, detail = "") {
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return !!pass;
}

async function main() {
  const browser = await open("desktop");
  const page = browser.page;
  let failures = 0;
  try {
    const audit = await page.evaluate(() => {
      const rawPairs = new Map();
      RT.forEach(route => {
        for (let i = 1; i < route.a.length; i++) {
          const a = route.a[i - 1], b = route.a[i], key = `${Math.min(a, b)}|${Math.max(a, b)}`;
          if (!rawPairs.has(key)) rawPairs.set(key, []);
          rawPairs.get(key).push(route.g);
        }
      });
      const rawDuplicates = [...rawPairs.entries()].filter(([, lines]) => lines.length > 1);
      const sharedPairs = rawDuplicates.filter(([, lines]) => GEO_SHARED_TRACK_GROUPS.some(group => group.every(line => lines.includes(line))));
      const runs = geoBaseRouteRuns("*");
      const rendered = new Map(), renderedPairs = new Map();
      runs.forEach(({ route, hops }) => hops.forEach(hop => {
        const pair = `${Math.min(hop.a, hop.b)}|${Math.max(hop.a, hop.b)}`;
        const key = geoSharedTrackKey(hop.g, hop.a, hop.b) || `${hop.g}|${pair}`;
        rendered.set(key, (rendered.get(key) || 0) + 1);
        if (!renderedPairs.has(pair)) renderedPairs.set(pair, []);
        renderedPairs.get(pair).push(hop.g);
      }));
      const badSharedTracks = [...rendered.entries()].filter(([, count]) => count > 1);
      const remainingDuplicatePairs = [...renderedPairs.values()].filter(lines => lines.length > 1).length;
      const sharedLineSegmentsPreserved = GEO_SHARED_TRACK_GROUPS.every(group => {
        const groupPairs = rawDuplicates.filter(([, lines]) => group.every(line => lines.includes(line)));
        return group.every(line => {
          const routePairs = new Set(geoBaseRouteRuns(line).flatMap(run => run.hops.map(hop => `${Math.min(hop.a, hop.b)}|${Math.max(hop.a, hop.b)}`)));
          return groupPairs.every(([pair]) => routePairs.has(pair));
        });
      });
      tab("geo");
      $("#gl").value = "*";
      S.route = null;
      S.routeMeta = null;
      drawGeo();
      const actualBasePolylines = GL.layers.filter(layer => layer.kind === "poly").length;
      const expectedBasePolylines = runs.length;
      const stations = Object.fromEntries(["강남", "건대입구"].map(name => {
        const station = ST.find(s => s.ko === name);
        const adjacent = rawDuplicates.filter(([pair]) => pair.split("|").map(Number).includes(station.i));
        return [name, adjacent.length];
      }));
      const distance = (a, b) => hv({ lat: a[0], lng: a[1] }, { lat: b[0], lng: b[1] });
      const overlongGeoHops = RT.flatMap(route => {
        const long = [];
        for (let i = 1; i < route.a.length; i++) {
          const a = ST[route.a[i - 1]], b = ST[route.a[i]], path = geoRoutePath([{ a: a.i, b: b.i, g: route.g }]);
          const pathLength = path.slice(1).reduce((sum, point, j) => sum + distance(path[j], point), 0);
          if (pathLength > Math.max(distance([a.lat, a.lng], [b.lat, b.lng]) * 3, 3)) {
            long.push(`${route.g}: ${a.ko} → ${b.ko}`);
          }
        }
        return long;
      });
      return {
        routeCount: RT.length,
        rawHopCount: RT.reduce((count, route) => count + route.a.length - 1, 0),
        uniqueStationPairs: rawPairs.size,
        rawDuplicatePairs: rawDuplicates.length,
        rawExtraRenders: rawDuplicates.reduce((count, [, lines]) => count + lines.length - 1, 0),
        sharedPhysicalPairs: sharedPairs.length,
        sharedPhysicalExtraRenders: sharedPairs.reduce((count, [, lines]) => {
          const group = GEO_SHARED_TRACK_GROUPS.find(members => members.every(line => lines.includes(line)));
          return count + (group ? group.length - 1 : 0);
        }, 0),
        renderedHopCount: runs.reduce((count, run) => count + run.hops.length, 0),
        duplicatePhysicalTrackKeys: badSharedTracks.length,
        remainingCoincidentStationPairs: remainingDuplicatePairs,
        sharedLineSegmentsPreserved,
        actualBasePolylines,
        expectedBasePolylines,
        stations,
        overlongGeoHops
      };
    });

    failures += check("RT duplicate-pair audit finds expected shared-track inventory", audit.rawDuplicatePairs === 20 && audit.rawExtraRenders === 21, `${audit.rawDuplicatePairs} pairs; ${audit.rawExtraRenders} extra renders`) ? 0 : 1;
    failures += check("shared physical segments render once in All Lines mode", audit.sharedPhysicalPairs === 17 && audit.sharedPhysicalExtraRenders === 17 && audit.duplicatePhysicalTrackKeys === 0 && audit.renderedHopCount === audit.rawHopCount - 17, `${audit.sharedPhysicalPairs} shared pairs; ${audit.renderedHopCount}/${audit.rawHopCount} hop renders`) ? 0 : 1;
    failures += check("line-specific views preserve each shared corridor", audit.sharedLineSegmentsPreserved) ? 0 : 1;
    failures += check("remaining repeated station pairs are intentional distinct lines", audit.remainingCoincidentStationPairs === 4) ? 0 : 1;
    failures += check("Gangnam and Konkuk neighborhoods have no repeated RT station pairs", audit.stations["강남"] === 0 && audit.stations["건대입구"] === 0, JSON.stringify(audit.stations)) ? 0 : 1;
    failures += check("rendered Leaflet base polyline count matches the de-duplicated runs", audit.actualBasePolylines === audit.expectedBasePolylines, `${audit.actualBasePolylines}/${audit.expectedBasePolylines}`) ? 0 : 1;
    failures += check("closed-loop adjacent station paths stay local", audit.overlongGeoHops.length === 0, audit.overlongGeoHops.join(", ")) ? 0 : 1;

    const route = await page.evaluate(() => {
      tab("route");
      $("#ra").value = "서울역";
      $("#rb").value = "강남";
      doRoute();
      showRouteOnMap(0, "geo");
      drawGeo();
      const overlayColors = GL.layers.filter(layer => layer.kind === "poly").map(layer => layer.o.color);
      return {
        routeActive: !!S.route,
        expectedHighlightStrokes: ["#0f172a", "#ffffff", "#e11d2e"].every(color => overlayColors.includes(color))
      };
    });
    failures += check("route highlight retains its layered styling", route.routeActive && route.expectedHighlightStrokes) ? 0 : 1;
    failures += check("browser reports no JavaScript errors", browser.errors.length === 0, browser.errors.join(" | ")) ? 0 : 1;
  } finally {
    await browser.close();
  }

  console.log(`\nGEO DUPLICATE AUDIT TOTAL 9  FAIL ${failures}`);
  process.exitCode = failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
