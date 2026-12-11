"""Evidence-based alias *candidates* for source station names the registry cannot match.

Several Korail stations are written in abbreviated or legacy form in the national
workbook (e.g. "대모산" for 대모산입구, "신판교" for 판교). Candidates are derived
from the train's own stop sequence: an unmatched stop that sits between two
matched stops must be the registry station(s) lying between them on that line.
A candidate is only proposed when many trains agree. Candidates are written to a
review table; the pipeline itself only uses entries stored in station_aliases.json.
"""

from collections import Counter, defaultdict


def infer_candidates(ctx, registry):
    results = []
    for line_key, sequences in ctx.gap_sequences.items():
        order = registry.ordinals(line_key)
        ordered = sorted((sid for sid in registry.line_members[line_key] if sid in order), key=lambda sid: order[sid])
        position = {sid: i for i, sid in enumerate(ordered)}
        votes = defaultdict(Counter)
        trains_with_name = Counter()
        for seq in sequences:
            matched = [(i, sid) for i, (sid, _) in enumerate(seq) if sid is not None and sid in position]
            if len(matched) < 2:
                continue
            trend = position[matched[-1][1]] - position[matched[0][1]]
            if trend == 0:
                continue
            step = 1 if trend > 0 else -1
            used = {sid for _, sid in matched}
            i = 0
            while i < len(seq):
                if seq[i][0] is not None:
                    i += 1
                    continue
                j = i
                while j < len(seq) and seq[j][0] is None:
                    j += 1
                names = [n for _, n in seq[i:j]]
                before = next((sid for sid, _ in reversed(seq[:i]) if sid is not None and sid in position), None)
                after = next((sid for sid, _ in seq[j:] if sid is not None and sid in position), None)
                gap = None
                if before is not None and after is not None:
                    gap = None
                    # prefer a single registry route that contains both neighbours (handles branches)
                    for route in (r for r in registry.routes if r[1] == line_key):
                        ids = route[3]
                        if before in ids and after in ids:
                            x, y = ids.index(before), ids.index(after)
                            seg = ids[x + 1:y] if x < y else list(reversed(ids[y + 1:x]))
                            gap = [sid for sid in seg if sid not in used]
                            break
                    if gap is None:
                        a, b = position[before], position[after]
                        lo, hi = min(a, b), max(a, b)
                        gap = [ordered[k] for k in range(lo + 1, hi) if ordered[k] not in used]
                        if a > b:
                            gap.reverse()
                elif after is not None and before is None:  # unmatched stops at the start of the train
                    b = position[after]
                    gap = [ordered[b - step * n] for n in range(len(names), 0, -1) if 0 <= b - step * n < len(ordered)]
                elif before is not None and after is None:  # unmatched stops at the end
                    a = position[before]
                    gap = [ordered[a + step * n] for n in range(1, len(names) + 1) if 0 <= a + step * n < len(ordered)]
                if gap is not None and len(gap) == len(names):
                    for name, sid in zip(names, gap):
                        votes[name][sid] += 1
                for name in names:
                    trains_with_name[name] += 1
                i = j
        for name, counter in votes.items():
            sid, support = counter.most_common(1)[0]
            total = trains_with_name[name]
            ko = registry.label(sid)[0]
            stem = name.lstrip("신1")
            similar = bool(stem) and (ko.startswith(stem) or stem in ko or ko in name)
            results.append({
                "lineKey": line_key, "source": name, "station": ko, "support": support, "trainsSeen": total,
                "consistency": round(support / total, 3), "nameSimilar": similar,
            })
    return sorted(results, key=lambda r: (r["lineKey"], -r["support"]))
