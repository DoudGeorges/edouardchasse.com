"""Shared planar silhouette used to render the board's contact shadow."""
import json

def hull(points):
    points = sorted(set(points))
    def turn(a, b, p):
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    def chain(items):
        result = []
        for point in items:
            while len(result) >= 2 and turn(result[-2], result[-1], point) <= 0:
                result.pop()
            result.append(point)
        return result
    return chain(points)[:-1] + chain(reversed(points))[:-1]

def write_shadow(file, groups):
    ground = min(p.z for corners in groups for p in corners) - .012
    outlines = []
    for corners in groups:
        outline = hull([(round(p.x + .42 * (p.z - ground), 4), round(p.y - .28 * (p.z - ground), 4))
                        for p in corners])
        if len(outline) >= 3:
            outlines.append(outline)
    file.write_text(json.dumps({"ground": ground, "polygons": outlines}), encoding="utf-8")
