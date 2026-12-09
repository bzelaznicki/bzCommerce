import { useEffect, useId, useRef, type RefObject } from 'react';

/** One tile of the trace, which the strip repeats so it can scroll without a seam. */
const WIDTH = 400;
const HEIGHT = 330;

const LANES = [59, 95, 131, 167, 203, 239, 275];

/** The task.Run fan-out: the parent on lane 2, its children on the three lanes under it. */
const FAN = { lane: 2, fork: 160, join: 280, end: 310 };
const CHILD = { from: FAN.fork + 12, run: 16 };

const BAR = 10;
const DEPTH: [number, number] = [5, -4];

/** How fast the strip runs while the card is hovered, in viewBox px a second, and its ease durations. */
const SPEED = 44;
const EASE_IN = 0.45;
const EASE_OUT = 0.28;

type Tone = 'white' | 'red';
type Bar = { lane: number; from: number; to: number; tone: Tone };
type Wait = { lane: number; from: number; to: number; tone: Tone; isDashed?: boolean };
type Faces = { top: string; front: string; side: string; groove: string };

/** Deterministic PRNG so the trace matches on the server and in the browser. */
function seeded(seed: number) {
    return () => {
        seed = (seed * 16807) % 2147483647;

        return (seed - 1) / 2147483646;
    };
}

function layTile(): { bars: Bar[]; waits: Wait[] } {
    const random = seeded(7);
    const between = (min: number, max: number) => Math.round(min + random() * (max - min));
    const bars: Bar[] = [];
    const waits: Wait[] = [];

    LANES.forEach((_, lane) => {
        const isFanLane = lane >= FAN.lane && lane <= FAN.lane + 3;
        let x = between(4, 40);

        while (x < WIDTH - 60) {
            const run = between(18, 40);
            const wait = between(26, 64);
            const tail = between(10, 24);
            const end = x + run + wait + tail;

            if (end > WIDTH - 12) break;
            if (isFanLane && end > FAN.fork - 20 && x < FAN.end + 16) {
                x = FAN.end + 16;
                continue;
            }

            bars.push(
                { lane, from: x, to: x + run, tone: 'white' },
                { lane, from: x + run + wait, to: end, tone: 'white' },
            );
            waits.push({ lane, from: x + run, to: x + run + wait, tone: 'white' });
            x = end + between(10, 26);
        }
    });

    bars.push(
        { lane: FAN.lane, from: FAN.fork - 30, to: FAN.fork, tone: 'red' },
        { lane: FAN.lane, from: FAN.join, to: FAN.end, tone: 'red' },
    );
    waits.push({ lane: FAN.lane, from: FAN.fork, to: FAN.join, tone: 'red', isDashed: true });
    [
        { lane: FAN.lane + 1, wait: 226, end: 248 },
        { lane: FAN.lane + 2, wait: 246, end: 266 },
        { lane: FAN.lane + 3, wait: 208, end: 230 },
    ].forEach(({ lane, wait, end }) => {
        bars.push(
            { lane, from: CHILD.from, to: CHILD.from + CHILD.run, tone: 'red' },
            { lane, from: wait, to: end, tone: 'red' },
        );
        waits.push({ lane, from: CHILD.from + CHILD.run, to: wait, tone: 'red' });
    });

    return { bars, waits };
}

const TILE = /* @__PURE__ */ layTile();

const LINE = { color: '#ffffff', minor: 0.11, major: 0.2 };
const LIFT = DEPTH[1] / 2;
const LANE_STEP = LANES[1] - LANES[0];
const DIVIDERS = [...LANES.map((y) => y - LANE_STEP / 2 + LIFT), LANES[LANES.length - 1] + LANE_STEP / 2 + LIFT];

function shade(hex: string, factor: number): string {
    const value = Number.parseInt(hex.slice(1), 16);
    const channel = (shift: number) => Math.round(Math.min(255, ((value >> shift) & 255) * factor));

    return `#${[16, 8, 0].map((shift) => channel(shift).toString(16).padStart(2, '0')).join('')}`;
}

const GO_FIELD = '#80874f';

const PALETTE: { field: string; faces: Record<Tone, Faces> } = {
    field: GO_FIELD,
    faces: {
        white: {
            top: shade(GO_FIELD, 0.88),
            front: shade(GO_FIELD, 0.54),
            side: shade(GO_FIELD, 0.35),
            groove: shade(GO_FIELD, 0.43),
        },
        red: { top: '#ffffff', front: '#f4f4e6', side: '#b8b98a', groove: '#e4e3c8' },
    },
};

const points = (...corners: [number, number][]) => corners.map(([x, y]) => `${x},${y}`).join(' ');

function mix(from: string, to: string, amount: number): string {
    const channels = (hex: string) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
    const [a, b] = [channels(from), channels(to)];

    return `#${a
        .map((value, index) =>
            Math.round(value + (b[index] - value) * amount)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;
}

function Grain({ id, amount = 0.6 }: { id: string; amount?: number }) {
    return (
        <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feTurbulence
                type="fractalNoise"
                baseFrequency="0.9"
                numOctaves="2"
                stitchTiles="stitch"
                result="turbulence"
            />
            <feColorMatrix
                in="turbulence"
                type="matrix"
                values="0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0.33 0.33 0.33 0 0  0 0 0 0 1"
                result="noise"
            />
            <feComposite
                in="SourceGraphic"
                in2="noise"
                operator="arithmetic"
                k1="0"
                k2="1"
                k3={amount}
                k4={-amount / 2}
                result="speckled"
            />
            <feComposite in="speckled" in2="SourceGraphic" operator="in" />
        </filter>
    );
}

function CardNoise({ id }: { id: string }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden
            className="pointer-events-none absolute inset-0 z-10 overflow-hidden mix-blend-overlay"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            style={{ opacity: 0.75 }}
        >
            <defs>
                <filter id={id}>
                    <feTurbulence type="turbulence" baseFrequency={1} numOctaves="1" stitchTiles="stitch" />
                    <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.8 0" />
                </filter>
            </defs>
            <rect width="100%" height="100%" filter={`url(#${id})`} />
        </svg>
    );
}

function Backdrop() {
    return (
        <g>
            {DIVIDERS.map((y, index) => (
                <line
                    key={y}
                    x1={0}
                    x2={WIDTH}
                    y1={y}
                    y2={y}
                    stroke={LINE.color}
                    strokeOpacity={index === 0 || index === DIVIDERS.length - 1 ? LINE.major : LINE.minor}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                />
            ))}
        </g>
    );
}

function FrontShades({ id }: { id: string }) {
    return (
        <>
            {(Object.keys(PALETTE.faces) as Tone[]).map((tone) => {
                const { top, front, side } = PALETTE.faces[tone];

                return (
                    <linearGradient key={tone} id={`${id}-${tone}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor={mix(front, top, 0.35)} />
                        <stop offset="1" stopColor={mix(front, side, 0.45)} />
                    </linearGradient>
                );
            })}
        </>
    );
}

function Slab({ bar, grain, shades }: { bar: Bar; grain: string; shades: string }) {
    const [dx, dy] = DEPTH;
    const top = LANES[bar.lane] - BAR / 2;
    const bottom = top + BAR;
    const faces = PALETTE.faces[bar.tone];

    return (
        <>
            <g filter={`url(#${grain})`}>
                <polygon
                    points={points(
                        [bar.to, top],
                        [bar.to + dx, top + dy],
                        [bar.to + dx, bottom + dy],
                        [bar.to, bottom],
                    )}
                    fill={faces.side}
                />
                <polygon
                    points={points([bar.from, top], [bar.from + dx, top + dy], [bar.to + dx, top + dy], [bar.to, top])}
                    fill={faces.top}
                />
                <rect
                    x={bar.from}
                    y={top}
                    width={bar.to - bar.from}
                    height={BAR}
                    fill={`url(#${shades}-${bar.tone})`}
                />
            </g>
            <polyline
                points={points([bar.from, top], [bar.to, top], [bar.to + dx, top + dy])}
                fill="none"
                stroke={mix(faces.top, '#ffffff', 0.6)}
                strokeOpacity={0.5}
                strokeWidth={0.75}
                strokeLinejoin="round"
                strokeLinecap="round"
            />
        </>
    );
}

function Tile({ offset, grain, shades }: { offset: number; grain: string; shades: string }) {
    const parentY = LANES[FAN.lane];
    const forkX = CHILD.from + (CHILD.run + DEPTH[0]) / 2;

    return (
        <g transform={`translate(${offset} 0)`}>
            <Backdrop />

            {TILE.waits.map((wait, index) => (
                <line
                    key={index}
                    x1={wait.from}
                    x2={wait.to}
                    y1={LANES[wait.lane]}
                    y2={LANES[wait.lane]}
                    stroke={PALETTE.faces[wait.tone].groove}
                    strokeWidth={1.25}
                    strokeDasharray={wait.isDashed ? '3 2' : undefined}
                />
            ))}

            <line
                x1={forkX}
                x2={forkX}
                y1={parentY}
                y2={LANES[FAN.lane + 3]}
                stroke={PALETTE.faces.red.groove}
                strokeWidth={1.5}
                strokeDasharray="2 2"
            />

            {TILE.bars.map((bar, index) => (
                <Slab key={index} bar={bar} grain={grain} shades={shades} />
            ))}
        </g>
    );
}

function useHoverScroll(strip: RefObject<SVGGElement | null>) {
    useEffect(() => {
        const element = strip.current;
        const card = element?.closest('.group');
        if (!element || !card || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

        let isHovered = false;
        let velocity = 0;
        let offset = 0;
        let frame = 0;
        let last = 0;

        const tick = (now: number) => {
            const seconds = last ? Math.min((now - last) / 1000, 0.05) : 0;
            last = now;

            const target = isHovered ? SPEED : 0;
            const ease = isHovered ? EASE_IN : EASE_OUT;
            velocity += (target - velocity) * (1 - Math.exp(-seconds / ease));
            offset = (offset + velocity * seconds) % WIDTH;
            element.setAttribute('transform', `translate(${-offset} 0)`);

            if (!isHovered && velocity < 0.5) {
                frame = 0;
                return;
            }
            frame = requestAnimationFrame(tick);
        };

        const start = () => {
            if (frame) return;
            last = 0;
            frame = requestAnimationFrame(tick);
        };
        const enter = () => {
            isHovered = true;
            start();
        };
        const leave = () => {
            isHovered = false;
        };

        card.addEventListener('pointerenter', enter);
        card.addEventListener('pointerleave', leave);

        return () => {
            cancelAnimationFrame(frame);
            card.removeEventListener('pointerenter', enter);
            card.removeEventListener('pointerleave', leave);
        };
    }, [strip]);
}

/**
 * Laravel Go's hero artwork: a goroutine trace on olive with running work as raised slabs, waits as connecting lines,
 * and one task.Run fan-out forking to three goroutines and joining them. On hover the lanes ease into motion.
 */
export function GoArtwork() {
    const id = useId();
    const grain = `${id}-grain`;
    const shades = `${id}-front`;
    const noise = `${id}-noise`;
    const strip = useRef<SVGGElement>(null);
    useHoverScroll(strip);

    return (
        <div className="absolute inset-0 overflow-hidden" style={{ backgroundColor: PALETTE.field }}>
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_52%_46%,rgba(255,255,245,0.09)_0%,rgba(36,40,18,0.22)_100%)]" />
            <CardNoise id={noise} />
            <svg
                aria-hidden
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                preserveAspectRatio="xMidYMid meet"
                className="absolute inset-y-0 left-1/2 aspect-[400/330] h-full -translate-x-1/2 overflow-visible"
            >
                <defs>
                    <Grain id={grain} amount={0.6} />
                    <FrontShades id={shades} />
                </defs>
                <g ref={strip}>
                    {[-WIDTH, 0, WIDTH, WIDTH * 2].map((offset) => (
                        <Tile key={offset} offset={offset} grain={grain} shades={shades} />
                    ))}
                </g>
            </svg>
        </div>
    );
}
