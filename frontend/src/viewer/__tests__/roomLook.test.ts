import { gridSegments, ROOM_PALETTES, roomPalette, START_VIEW, startView, wallVisibility } from '../../../viewer/src/playback';

const room = { width: 3.2, length: 2.6, height: 2.5 };

describe('startView (#136)', () => {
  it('looks down at the room from the front-right corner, 35–45° below the horizon', () => {
    const { position, target } = startView(room, 50, 0.6);
    const d = position.map((v, i) => v - target[i]);
    const down = (Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI;
    expect(down).toBeGreaterThanOrEqual(35);
    expect(down).toBeLessThanOrEqual(45);
    expect(position[0]).toBeGreaterThan(0); // right
    expect(position[2]).toBeGreaterThan(room.length / 2); // in front of the open side
  });

  it('backs off further on a narrow (portrait) screen so the room still fits', () => {
    expect(startView(room, 50, 0.5).distance).toBeGreaterThan(startView(room, 50, 1.5).distance);
  });

  it('fits the bounding sphere in the narrower field of view', () => {
    const { distance } = startView(room, 50, 2, { ...START_VIEW, margin: 1 });
    const r = 0.5 * Math.hypot(3.2, 2.6, 2.5);
    expect(distance * Math.sin((25 * Math.PI) / 180)).toBeCloseTo(r, 6);
  });
});

describe('wallVisibility (#136)', () => {
  it('hides only the walls the camera is behind', () => {
    expect(wallVisibility([0, 3, 5], room)).toEqual({ back: true, left: true, right: true });
    expect(wallVisibility([4, 3, 5], room)).toEqual({ back: true, left: true, right: false });
    expect(wallVisibility([-4, 3, -5], room)).toEqual({ back: false, left: false, right: true });
  });

  it('from the start view, keeps the back and left walls and cuts away the near right wall', () => {
    const { position } = startView(room, 50, 0.6);
    const v = wallVisibility(position, room);
    expect(v.back).toBe(true);
    expect(v.left).toBe(true);
    expect(v.right).toBe(false);
  });
});

describe('gridSegments (#136)', () => {
  it('draws 0.5 m cells inside the footprint, without the outline', () => {
    const segs = gridSegments(2, 1, 0.5);
    const xs = segs.filter((s) => s[0] === s[2]).map((s) => s[0]);
    const zs = segs.filter((s) => s[1] === s[3]).map((s) => s[1]);
    expect(xs).toEqual([-0.5, 0, 0.5]);
    expect(zs).toEqual([0]);
    for (const [x0, z0, x1, z1] of segs) {
      for (const [x, z] of [[x0, z0], [x1, z1]]) {
        expect(Math.abs(x)).toBeLessThanOrEqual(1);
        expect(Math.abs(z)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('handles rooms that are not whole multiples of the cell', () => {
    const segs = gridSegments(3.2, 2.6, 0.5);
    expect(segs.filter((s) => s[0] === s[2]).map((s) => s[0])).toEqual([-1.5, -1, -0.5, 0, 0.5, 1, 1.5]);
    expect(segs.filter((s) => s[1] === s[3])).toHaveLength(5);
  });
});

describe('roomPalette (#136)', () => {
  it('follows the app theme, light by default', () => {
    expect(roomPalette('dark')).toBe(ROOM_PALETTES.dark);
    expect(roomPalette('light')).toBe(ROOM_PALETTES.light);
    expect(roomPalette(undefined)).toBe(ROOM_PALETTES.light);
  });

  it('dark room sits on the app dark background, with the floor grid lighter than the floor', () => {
    expect(ROOM_PALETTES.dark.background).toBe('#121117');
    const lum = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);
    expect(lum(ROOM_PALETTES.dark.grid)).toBeGreaterThan(lum(ROOM_PALETTES.dark.floor));
    expect(lum(ROOM_PALETTES.light.grid)).toBeLessThan(lum(ROOM_PALETTES.light.floor));
  });
});

describe('the demo room keeps its real wall and floor colours (#155)', () => {
  const shell = { wall: '#D5D3CD', floor: '#AF9171' };

  it('in light and dark: same walls, floor and lighting; only the background follows the theme', () => {
    const light = roomPalette('light', shell);
    const dark = roomPalette('dark', shell);
    for (const p of [light, dark]) {
      expect(p.wall).toBe('#D5D3CD');
      expect(p.floor).toBe('#AF9171');
    }
    expect({ ...dark, background: '' }).toEqual({ ...light, background: '' });
    expect(light.background).toBe(ROOM_PALETTES.light.background);
    expect(dark.background).toBe(ROOM_PALETTES.dark.background);
  });

  it('rooms without a shell keep the #136 grey palettes', () => {
    expect(roomPalette('dark', null)).toBe(ROOM_PALETTES.dark);
    expect(roomPalette('light', undefined)).toBe(ROOM_PALETTES.light);
  });
});

describe('wheelchair route branch (#178)', () => {
  it('the blocked desk route branches off the bed route at their last shared point', async () => {
    const { branchStart } = jest.requireActual<typeof import('../../../viewer/src/playback')>('../../../viewer/src/playback');
    const { accessibility } = jest.requireActual<typeof import('../../api/accessibility')>('../../api/accessibility');
    const routes = (accessibility.runs.baseline as unknown as { routes: { id: string; points: [number, number][] }[] }).routes;
    const bed = routes.find((r) => r.id === 'route_bed')!.points;
    const desk = routes.find((r) => r.id === 'route_desk')!.points;
    const at = branchStart(desk, [bed]);
    expect(desk[at]).toEqual([0.09, 0.6]);
    expect(desk.slice(at)).toEqual([[0.09, 0.6], [0.09, -0.15]]);
    // No clear route: the whole blocked route is the branch.
    expect(branchStart(desk, [])).toBe(0);
    // Diverging at once: from the start.
    expect(branchStart([[0, 0], [1, 1]], [[[5, 5], [6, 6]]])).toBe(0);
  });
});
