import { AudioLines, Download, ImagePlus, Maximize2, Minimize2, Paintbrush, RotateCcw, Scaling, SlidersHorizontal, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import "./wobble.css";

const jiggleSounds = Object.values(
  import.meta.glob<string>("./assets/voice/current/**/*.mp3", {
    eager: true,
    import: "default",
    query: "?url&no-inline",
  }),
);

type JiggleSound = { url: string; startFraction: number };

function prepareJiggleSound(audio: HTMLAudioElement, sound: JiggleSound) {
  audio.preload = "none";
  audio.src = sound.url;
  audio.loop = true;
  // Set a positive initial position even while the browser is loading metadata.
  audio.currentTime = 1;
  audio.onloadedmetadata = () => {
    const duration = audio.duration;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const earliest = Math.min(1, duration / 4);
    const latest = Math.max(earliest, duration - Math.min(5, duration / 2));
    audio.currentTime = earliest + (latest - earliest) * sound.startFraction;
  };
}

type Photo = { src: string; title: string };
type GalleryPhoto = Photo & { slug: string };
type Pull = {
  x: number;
  y: number;
  dx: number;
  dy: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  held: boolean;
};
type Point = { x: number; y: number };
type Pose = { at: number; dx: number; dy: number };
type Gesture = { poses: Pose[]; release: Pull; sound?: JiggleSound };
type EngineSettings = {
  area: number; time: number; painting: boolean; preset: MotionPreset;
  strength: number; brushSize: number; erasing: boolean;
};
const STRENGTH_KEY = "photo-jiggle-strength";
const BRUSH_SIZE_KEY = "photo-jiggle-brush-size";

function readSlider(key: string, min: number, max: number, fallback: number) {
  try {
    const value = Number(localStorage.getItem(key));
    if (Number.isInteger(value) && value >= min && value <= max) return value;
  } catch {
    // Use the default when browser storage is unavailable.
  }
  return fallback;
}

function saveSlider(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Keep the in-page setting when browser storage is unavailable.
  }
}
const DEFAULT_EFFECT_AREA = 12;
const MIN_EFFECT_AREA = 6;
const MAX_EFFECT_AREA = 35;
const EFFECT_AREA_KEY = "photo-wobble-effect-area";
const JIGGLE_TIME_KEY = "photo-jiggle-time";
const MIN_JIGGLE_TIME = 1;
const MAX_JIGGLE_TIME = 4;
const JIGGLE_TIME_STEP = 0.5;
const JIGGLE_SOUND_TAIL_MS = 1400;
const MOTION_PRESET_KEY = "photo-jiggle-motion-preset";
const MOTION_PRESETS = {
  soft: { label: "Soft", stiffness: 190, damping: 22 },
  rubber: { label: "Rubber", stiffness: 295, damping: 10 },
  jelly: { label: "Jelly", stiffness: 125, damping: 6 },
} as const;
type MotionPreset = keyof typeof MOTION_PRESETS;

function readMotionPreset(): MotionPreset {
  try {
    const saved = localStorage.getItem(MOTION_PRESET_KEY);
    if (saved === "soft" || saved === "rubber" || saved === "jelly") return saved;
  } catch {
    // Use the default when browser storage is unavailable.
  }
  return "rubber";
}

function readJiggleTime() {
  try {
    const saved = Number(localStorage.getItem(JIGGLE_TIME_KEY));
    if (saved >= MIN_JIGGLE_TIME && saved <= MAX_JIGGLE_TIME && Number.isInteger(saved / JIGGLE_TIME_STEP)) {
      return saved;
    }
  } catch {
    // The slider still works when browser storage is unavailable.
  }
  return MIN_JIGGLE_TIME;
}

function readEffectArea() {
  try {
    const saved = Number(localStorage.getItem(EFFECT_AREA_KEY));
    if (Number.isInteger(saved) && saved >= MIN_EFFECT_AREA && saved <= MAX_EFFECT_AREA) {
      return saved;
    }
  } catch {
    // The slider still works when browser storage is unavailable.
  }
  return DEFAULT_EFFECT_AREA;
}

function paintTriangle(
  ctx: CanvasRenderingContext2D,
  image: HTMLCanvasElement,
  a: Point,
  b: Point,
  c: Point,
  x: number,
  y: number,
  stepX: number,
  stepY: number,
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(
    (b.x - a.x) / stepX, (b.y - a.y) / stepX,
    (c.x - a.x) / stepY, (c.y - a.y) / stepY,
    a.x, a.y,
  );
  // Sample beyond the cell so filtering can interpolate across its edges.
  ctx.drawImage(image, -x, -y);
  ctx.restore();
}

function attachWobble(
  canvas: HTMLCanvasElement,
  photo: HTMLImageElement,
  settings: EngineSettings,
  onChange?: (canUndo: boolean, canReplay: boolean, replaying: boolean) => void,
  soundUrls: readonly string[] = [],
) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const texture = document.createElement("canvas");
  const textureCtx = texture.getContext("2d", { alpha: false });
  if (!ctx || !textureCtx) throw new Error("Canvas is unavailable");
  const scale = Math.min(1, 960 / Math.max(photo.naturalWidth, photo.naturalHeight));
  const width = Math.max(1, Math.round(photo.naturalWidth * scale));
  const height = Math.max(1, Math.round(photo.naturalHeight * scale));
  texture.width = canvas.width = width;
  texture.height = canvas.height = height;
  textureCtx.fillStyle = "#18181b";
  textureCtx.fillRect(0, 0, width, height);
  textureCtx.drawImage(photo, 0, 0, width, height);
  ctx.drawImage(texture, 0, 0);

  const shortSide = Math.min(width, height);
  const getRadius = () => shortSide * settings.area / 100;
  const columns = 32;
  const rows = 32;
  const stepX = width / columns;
  const stepY = height / rows;
  const pulls = new Map<number, Pull>();
  const points = Array.from({ length: (rows + 1) * (columns + 1) }, (_, index) => ({
    x: (index % (columns + 1)) * stepX,
    y: Math.floor(index / (columns + 1)) * stepY,
  }));
  const warped = points.map((point) => ({ ...point }));
  const mask = new Float32Array(points.length);
  const strokes = new Map<number, Point>();
  const undoStack: Array<{ mask: Float32Array; hasPaint: boolean }> = [];
  const gestures = new Map<number, { started: number; moved: boolean; poses: Pose[] }>();
  let lastGesture: Gesture | undefined;
  let playback: {
    gesture: Gesture;
    started?: number;
    index: number;
    loop: boolean;
    finish: (completed: boolean) => void;
  } | undefined;
  const replayId = -1;
  let hasPaint = false;
  let frame = 0;
  let lastTime = 0;
  let jiggleAudio: HTMLAudioElement | undefined;
  let soundTimer: number | undefined;
  let lastSound: JiggleSound | undefined;

  function playJiggleSound() {
    if (!soundUrls.length) return;
    window.clearTimeout(soundTimer);
    jiggleAudio ??= new Audio();
    if (!jiggleAudio.src) {
      lastSound = {
        url: soundUrls[Math.floor(Math.random() * soundUrls.length)],
        startFraction: Math.random(),
      };
      prepareJiggleSound(jiggleAudio, lastSound);
    }
    void jiggleAudio.play().catch(() => {});
  }

  function stopJiggleSound() {
    window.clearTimeout(soundTimer);
    if (!jiggleAudio?.hasAttribute("src")) return;
    jiggleAudio.pause();
    jiggleAudio.onloadedmetadata = null;
    jiggleAudio.removeAttribute("src");
    jiggleAudio.load();
  }

  function notify() {
    onChange?.(undoStack.length > 0, !!lastGesture, !!playback);
  }

  function stopReplay(completed: boolean) {
    if (!playback) return;
    const { finish } = playback;
    playback = undefined;
    pulls.delete(replayId);
    notify();
    finish(completed);
  }

  function saveMask() {
    undoStack.push({ mask: mask.slice(), hasPaint });
    if (undoStack.length > 30) undoStack.shift();
    notify();
  }

  function render(time: number) {
    frame = 0;
    const elapsed = lastTime ? Math.min((time - lastTime) / 1000, 1 / 30) : 1 / 60;
    lastTime = time;
    const preset = MOTION_PRESETS[settings.preset];
    if (playback && !pulls.has(replayId)) {
      const { gesture } = playback;
      playback.started ??= time;
      const offset = time - playback.started + (gesture.poses[0]?.at ?? 0);
      while (playback.index < gesture.poses.length && gesture.poses[playback.index].at <= offset) {
        playback.index++;
      }
      if (playback.index === gesture.poses.length) {
        pulls.set(replayId, { ...gesture.release });
      }
    }
    for (const [id, pull] of pulls) {
      const steps = Math.ceil(elapsed * 240);
      const dt = elapsed / steps;
      for (let step = 0; step < steps; step++) {
        const stiffness = pull.held ? 680 : preset.stiffness;
        const damping = pull.held ? 35 : preset.damping / settings.time;
        pull.vx += ((pull.targetX - pull.dx) * stiffness - pull.vx * damping) * dt;
        pull.vy += ((pull.targetY - pull.dy) * stiffness - pull.vy * damping) * dt;
        pull.dx += pull.vx * dt;
        pull.dy += pull.vy * dt;
      }
      if (!pull.held && Math.hypot(pull.dx, pull.dy, pull.vx / 20, pull.vy / 20) < 0.12) {
        pulls.delete(id);
      } else if (pull.held) {
        const gesture = gestures.get(id);
        if (gesture?.moved) {
          gesture.poses.push({ at: time - gesture.started, dx: pull.dx, dy: pull.dy });
          while (gesture.poses.length > 180 || gesture.poses.at(-1)!.at - gesture.poses[0].at > 3000) {
            gesture.poses.shift();
          }
        }
      }
    }

    if (!ctx) return;
    ctx.drawImage(texture, 0, 0);
    if (settings.painting) {
      if (hasPaint) {
        for (let row = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++) {
            const i = row * (columns + 1) + column;
            const j = i + columns + 1;
            const opacity = (mask[i] + mask[i + 1] + mask[j] + mask[j + 1]) * 0.12;
            if (!opacity) continue;
            ctx.fillStyle = `rgba(45, 212, 191, ${opacity})`;
            ctx.fillRect(points[i].x, points[i].y, stepX, stepY);
          }
        }
      }
      return;
    }
    if (playback && playback.index === playback.gesture.poses.length && !pulls.has(replayId)) {
      if (playback.loop) {
        playback.index = 0;
        playback.started = undefined;
        wake();
        return;
      }
      stopReplay(true);
    }
    if (!pulls.size && !playback) {
      lastTime = 0;
      return;
    }
    const radius = getRadius();
    points.forEach(({ x, y }, index) => {
      const edge = Math.min(1, x / radius, (width - x) / radius, y / radius, (height - y) / radius);
      let dx = 0;
      let dy = 0;
      for (const pull of pulls.values()) {
        const distance = Math.hypot(x - pull.x, y - pull.y) / radius;
        const weight = hasPaint ? 1 : Math.max(0, 1 - distance * distance) ** 2;
        dx += pull.dx * weight;
        dy += pull.dy * weight;
      }
      if (playback && playback.index < playback.gesture.poses.length) {
        const { gesture, index: poseIndex } = playback;
        const pose = gesture.poses[Math.max(0, poseIndex - 1)];
        const distance = Math.hypot(x - gesture.release.x, y - gesture.release.y) / radius;
        const weight = hasPaint ? 1 : Math.max(0, 1 - distance * distance) ** 2;
        dx += pose.dx * weight;
        dy += pose.dy * weight;
      }
      dx *= settings.strength / 100;
      dy *= settings.strength / 100;
      const limit = Math.max(1, Math.hypot(dx, dy) / (radius * 0.52));
      const mobility = hasPaint ? mask[index] : 1;
      warped[index].x = x + edge * mobility * dx / limit;
      warped[index].y = y + edge * mobility * dy / limit;
    });

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const i = row * (columns + 1) + column;
        const j = i + columns + 1;
        if ([i, i + 1, j, j + 1].every((index) =>
          warped[index].x === points[index].x && warped[index].y === points[index].y
        )) continue;
        const { x, y } = points[i];
        paintTriangle(ctx, texture, warped[i], warped[i + 1], warped[j], x, y, stepX, stepY);
        paintTriangle(ctx, texture, warped[j + 1], warped[j], warped[i + 1],
          x + stepX, y + stepY, -stepX, -stepY);
      }
    }
    if (playback || [...pulls.values()].some((pull) => !pull.held ||
      Math.hypot(pull.targetX - pull.dx, pull.targetY - pull.dy, pull.vx / 20, pull.vy / 20) > 0.12)) {
      frame = requestAnimationFrame(render);
    } else {
      lastTime = 0;
    }
  }

  function wake() {
    if (!frame) frame = requestAnimationFrame(render);
  }
  function position(event: PointerEvent) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * width / bounds.width,
      y: (event.clientY - bounds.top) * height / bounds.height,
    };
  }
  function paint(from: Point, to: Point) {
    const brushRadius = shortSide * settings.brushSize / 100;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    points.forEach(({ x, y }, index) => {
      const projection = lengthSquared ? ((x - from.x) * dx + (y - from.y) * dy) / lengthSquared : 0;
      const t = Math.max(0, Math.min(1, projection));
      const distance = Math.hypot(x - from.x - t * dx, y - from.y - t * dy);
      const weight = Math.max(0, 1 - (distance / brushRadius) ** 2) ** 2;
      if (settings.erasing) {
        mask[index] = Math.max(0, mask[index] - weight);
      } else {
        mask[index] = Math.max(mask[index], weight);
        if (weight > 0) hasPaint = true;
      }
    });
    wake();
  }
  function start(event: PointerEvent) {
    if (playback || event.button !== 0 || [...pulls.values()].filter((pull) => pull.held).length >= 4) return;
    const stage = canvas.parentElement;
    if (event.pointerType === "touch" && stage?.classList.contains("wobble-pan-mode") &&
      stage.scrollWidth > stage.clientWidth) return;
    const point = position(event);
    canvas.setPointerCapture(event.pointerId);
    if (settings.painting) {
      if (strokes.size) return;
      saveMask();
      strokes.set(event.pointerId, point);
      paint(point, point);
      return;
    }
    if (onChange) gestures.set(event.pointerId, { started: performance.now(), moved: false, poses: [] });
    pulls.set(event.pointerId, { ...point, dx: 0, dy: 0, vx: 0, vy: 0, targetX: 0, targetY: 0, held: true });
    playJiggleSound();
    canvas.classList.add("is-grabbing");
  }
  function move(event: PointerEvent) {
    const previous = strokes.get(event.pointerId);
    if (previous) {
      const point = position(event);
      paint(previous, point);
      strokes.set(event.pointerId, point);
      return;
    }
    const pull = pulls.get(event.pointerId);
    if (!pull?.held) return;
    const point = position(event);
    const dx = point.x - pull.x;
    const dy = point.y - pull.y;
    const gesture = gestures.get(event.pointerId);
    if (gesture && Math.hypot(dx, dy) >= 3) gesture.moved = true;
    const limit = Math.max(1, Math.hypot(dx, dy) / (getRadius() * 0.52));
    pull.targetX = dx / limit;
    pull.targetY = dy / limit;
    wake();
  }
  function release(event: PointerEvent) {
    if (strokes.delete(event.pointerId)) return;
    const pull = pulls.get(event.pointerId);
    if (!pull?.held) return;
    const gesture = gestures.get(event.pointerId);
    gestures.delete(event.pointerId);
    if (event.type === "pointerup" && Math.hypot(pull.dx, pull.dy, pull.targetX, pull.targetY) < 3 && !gesture?.moved) {
      pull.vy = -Math.max(4, getRadius() * 2.2);
    } else if (Math.hypot(pull.dx, pull.dy) < 0.5) {
      pull.vx += pull.targetX * 12;
      pull.vy += pull.targetY * 12;
    }
    pull.held = false;
    // Carry some of the pull outward before the spring brings it back.
    pull.vx += pull.dx * 4;
    pull.vy += pull.dy * 4;
    pull.targetX = pull.targetY = 0;
    if (event.type === "pointerup" && gesture) {
      lastGesture = { poses: gesture.poses, release: { ...pull }, sound: lastSound };
      notify();
    }
    if (event.type === "pointerup" && jiggleAudio?.paused) playJiggleSound();
    if (![...pulls.values()].some((active) => active.held)) {
      canvas.classList.remove("is-grabbing");
      soundTimer = window.setTimeout(stopJiggleSound, JIGGLE_SOUND_TAIL_MS * settings.time);
    }
    wake();
  }
  canvas.addEventListener("pointerdown", start);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);
  function dispose() {
    stopJiggleSound();
    cancelAnimationFrame(frame);
    stopReplay(false);
    canvas.classList.remove("is-grabbing", "is-painting");
    canvas.removeEventListener("pointerdown", start);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", release);
    canvas.removeEventListener("pointercancel", release);
    canvas.removeEventListener("lostpointercapture", release);
  }
  return {
    dispose,
    exportSound() {
      const poses = lastGesture?.poses;
      const dragMs = poses?.length ? poses[poses.length - 1].at - poses[0].at : 0;
      return lastGesture?.sound
        ? { ...lastGesture.sound, duration: dragMs + JIGGLE_SOUND_TAIL_MS * settings.time }
        : undefined;
    },
    changeTool() {
      stopJiggleSound();
      pulls.clear();
      strokes.clear();
      gestures.clear();
      lastTime = 0;
      canvas.classList.toggle("is-painting", settings.painting);
      canvas.classList.remove("is-grabbing");
      wake();
    },
    clearPaint() {
      if (!hasPaint) return;
      saveMask();
      mask.fill(0);
      hasPaint = false;
      wake();
    },
    undoPaint() {
      const previous = undoStack.pop();
      if (!previous) return;
      mask.set(previous.mask);
      hasPaint = previous.hasPaint;
      notify();
      wake();
    },
    stopLoop() {
      if (!playback?.loop) return;
      stopReplay(false);
      wake();
    },
    replay(loop: boolean, finish: (completed: boolean) => void = () => {}) {
      if (!lastGesture || playback || settings.painting) return false;
      stopJiggleSound();
      pulls.clear();
      gestures.clear();
      canvas.classList.remove("is-grabbing");
      lastTime = 0;
      playback = { gesture: lastGesture, index: 0, loop, finish };
      notify();
      wake();
      return true;
    },
  };
}

export function InlineJiggle({ photo }: { photo: Photo }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const image = new Image();
    let dispose: (() => void) | undefined;
    image.onload = () => {
      if (!canvas.current) return;
      try {
        dispose = attachWobble(canvas.current, image, {
          area: readEffectArea(),
          time: readJiggleTime(),
          preset: readMotionPreset(),
          painting: false,
          strength: readSlider(STRENGTH_KEY, 10, 150, 100),
          brushSize: 9,
          erasing: false,
        }).dispose;
        setStatus("ready");
      } catch {
        setStatus("error");
      }
    };
    image.onerror = () => setStatus("error");
    image.src = photo.src;
    return () => {
      image.onload = image.onerror = null;
      dispose?.();
    };
  }, [photo.src]);

  return (
    <div className="inline-jiggle">
      <canvas ref={canvas} hidden={status !== "ready"} role="img" aria-label={photo.title} />
      {status !== "ready" && <img src={photo.src} alt={photo.title} />}
      {status === "error" && <p role="status">Jiggle couldn’t open this image.</p>}
    </div>
  );
}

function galleryExportUrl(source: string) {
  try {
    const image = new URL(source, location.href);
    const galleryPath = image.pathname.startsWith("/socialupload/") ||
      image.pathname.startsWith("/gallery/images/");
    if (image.origin === "https://www.hentaititties.com" &&
        image.origin !== location.origin && galleryPath) {
      // Separate export requests from previews and from requests on other origins.
      image.searchParams.set("jiggle-cors", "2");
      image.searchParams.set("jiggle-origin", location.origin);
      return image.href;
    }
  } catch {
    // Keep the original URL when it cannot be parsed.
  }
  return source;
}

export default function WobblePage({ galleryPhoto, gallerySelected, galleryPhotos }: {
  galleryPhoto?: Photo;
  gallerySelected: boolean;
  galleryPhotos: GalleryPhoto[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File>();
  const workspace = useRef<HTMLDialogElement>(null);
  const previewStage = useRef<HTMLDivElement>(null);
  const [fitHeight, setFitHeight] = useState(false);
  const [panMode, setPanMode] = useState(false);
  const fullscreenButton = useRef<HTMLButtonElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [inlineControls, setInlineControls] = useState(true);
  const [fullscreenControls, setFullscreenControls] = useState(false);
  const controlsOpen = fullscreen ? fullscreenControls : inlineControls;
  const [selectedPhoto, setSelectedPhoto] = useState<GalleryPhoto>();
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [fileError, setFileError] = useState("");
  const [effectArea, setEffectArea] = useState(readEffectArea);
  const [jiggleTime, setJiggleTime] = useState(readJiggleTime);
  const [preset, setPreset] = useState(readMotionPreset);
  const [painting, setPainting] = useState(false);
  const [strength, setStrength] = useState(() => readSlider(STRENGTH_KEY, 10, 150, 100));
  const [brushSize, setBrushSize] = useState(() => readSlider(BRUSH_SIZE_KEY, 3, 25, 9));
  const [erasing, setErasing] = useState(false);
  const [{ canUndo, canReplay, replaying }, setActions] = useState({ canUndo: false, canReplay: false, replaying: false });
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const settings = useRef<EngineSettings>({ area: effectArea, time: jiggleTime, painting, preset, strength, brushSize, erasing });
  const engine = useRef<ReturnType<typeof attachWobble>>(null);
  const [status, setStatus] = useState<{ source: File | string; state: string }>({ source: "", state: "" });
  const currentPhoto = selectedPhoto ?? galleryPhoto;
  const title = file?.name ?? currentPhoto?.title;
  const source = file ? "" : currentPhoto?.src;
  const sourceKey = file ?? source ?? "";

  useEffect(() => {
    if (!file && !source) return;
    const url = file ? URL.createObjectURL(file) : source!;
    const exportUrl = file ? url : galleryExportUrl(url);
    const photo = new Image();
    let active = true;
    let triedOriginal = exportUrl === url;
    if (!file) photo.crossOrigin = "anonymous";
    photo.onload = () => {
      if (!canvas.current) return;
      try {
        engine.current = attachWobble(canvas.current, photo, settings.current, (canUndo, canReplay, replaying) => {
          if (active) setActions({ canUndo, canReplay, replaying });
        }, jiggleSounds);
        engine.current.changeTool();
        setActions({ canUndo: false, canReplay: false, replaying: false });
        setStatus({ source: sourceKey, state: "ready" });
      } catch {
        setStatus({ source: sourceKey, state: "error" });
      }
    };
    photo.onerror = () => {
      if (photo.crossOrigin === "anonymous") {
        if (!triedOriginal) {
          triedOriginal = true;
          photo.src = url;
          return;
        }
        photo.removeAttribute("crossorigin");
        photo.src = url;
        return;
      }
      setStatus({ source: sourceKey, state: "error" });
    };
    photo.src = exportUrl;
    return () => {
      active = false;
      photo.onload = photo.onerror = null;
      engine.current?.dispose();
      engine.current = null;
      if (file) URL.revokeObjectURL(url);
    };
  }, [file, source, sourceKey]);

  function exportReplay() {
    if (!canvas.current || !engine.current || exporting) return;
    setExportStatus("");
    if (typeof MediaRecorder === "undefined" || !canvas.current.captureStream) {
      setExportStatus("Video export is unavailable in this browser.");
      return;
    }
    let stream: MediaStream | undefined;
    let audioContext: AudioContext | undefined;
    let exportAudio: HTMLAudioElement | undefined;
    let audioTimer: number | undefined;
    const cleanup = () => {
      window.clearTimeout(audioTimer);
      if (exportAudio) {
        exportAudio.pause();
        exportAudio.onloadedmetadata = null;
        exportAudio.removeAttribute("src");
        exportAudio.load();
      }
      stream?.getTracks().forEach((track) => track.stop());
      if (audioContext && audioContext.state !== "closed") void audioContext.close().catch(() => {});
    };
    try {
      stream = canvas.current.captureStream(30);
      const sound = engine.current.exportSound();
      if (sound) {
        audioContext = new AudioContext();
        exportAudio = new Audio();
        prepareJiggleSound(exportAudio, sound);
        const audioDestination = audioContext.createMediaStreamDestination();
        audioContext.createMediaElementSource(exportAudio).connect(audioDestination);
        for (const track of audioDestination.stream.getAudioTracks()) stream.addTrack(track);
      }
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      let completed = false;
      let soundFinished = !sound;
      const stopRecorder = () => {
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        cleanup();
        setExporting(false);
        setExportStatus("The video couldn’t be recorded.");
      };
      recorder.onstop = () => {
        cleanup();
        setExporting(false);
        if (!completed || !chunks.length) return;
        const mime = recorder.mimeType || chunks[0].type;
        const url = URL.createObjectURL(new Blob(chunks, { type: mime }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `photo-jiggle.${mime.includes("mp4") ? "mp4" : "webm"}`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      recorder.start();
      setExporting(true);
      if (!engine.current.replay(false, (finished) => {
        completed = finished;
        if (!finished || soundFinished) stopRecorder();
      })) {
        stopRecorder();
        return;
      }
      if (sound && audioContext && exportAudio) {
        void Promise.all([audioContext.resume(), exportAudio.play()]).then(() => {
          if (recorder.state === "inactive") return;
          audioTimer = window.setTimeout(() => {
            exportAudio?.pause();
            soundFinished = true;
            if (completed) stopRecorder();
          }, sound.duration);
        }).catch(() => {
          if (recorder.state === "inactive") return;
          completed = false;
          setExportStatus("The sound couldn't be recorded. Try exporting again.");
          stopRecorder();
        });
      }
    } catch (error) {
      cleanup();
      setExportStatus(error instanceof DOMException && error.name === "SecurityError"
        ? "This gallery image can’t be exported. Choose a photo from your device to export it."
        : "Video export is unavailable in this browser.");
    }
  }

  function choose(next?: File) {
    if (!next || exporting) return;
    if (next.type && !next.type.startsWith("image/")) {
      setFileError("Choose an image file, such as a JPG, PNG, or WebP.");
      return;
    }
    setFileError("");
    setExportStatus("");
    setFile(next);
  }
  const ready = !!title && status.source === sourceKey && status.state === "ready";

  useEffect(() => {
    if (!fitHeight || !ready) return;
    const frame = requestAnimationFrame(() => {
      const stage = previewStage.current;
      if (stage) stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [fitHeight, ready, sourceKey, fullscreen]);

  function toggleFullscreen() {
    const dialog = workspace.current;
    if (!dialog) return;
    dialog.close();
    if (fullscreen) {
      dialog.show();
    } else {
      setFullscreenControls(false);
      dialog.showModal();
    }
    setFullscreen(!fullscreen);
    fullscreenButton.current?.focus({ preventScroll: true });
  }

  return (
    <main className="content wobble-page" onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
      <div className="wobble-heading">
        <div>
          <h1><span className="wobble-mark"><AudioLines aria-hidden="true" /></span>Photo Jiggle</h1>
          <p>Tap to bounce. Drag and release to stretch.</p>
        </div>
        <div className="wobble-source-actions">
          <Button type="button" variant="outline" aria-expanded={galleryOpen}
            aria-controls="jiggle-gallery" onClick={() => setGalleryOpen((open) => !open)}>
            <ImagePlus aria-hidden="true" /> Browse gallery
          </Button>
          <Button className="wobble-primary" type="button" disabled={exporting} onClick={() => input.current?.click()}>
            <Upload aria-hidden="true" /> Upload photo
          </Button>
        </div>
        <input ref={input} type="file" accept="image/*" hidden onChange={(event) => {
          choose(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
      </div>
      <section id="jiggle-gallery" aria-label="Gallery photos" hidden={!galleryOpen}>
        {galleryOpen && (
          <div className="wobble-gallery">
            {galleryPhotos.length === 0 && <p role="status">No gallery photos available.</p>}
            {galleryPhotos.map((photo) => (
              <button key={photo.slug} type="button" disabled={exporting}
                aria-pressed={source === photo.src}
                onClick={() => {
                  setFile(undefined);
                  setFileError("");
                  setExportStatus("");
                  setSelectedPhoto(photo);
                }}>
                <img src={photo.src} alt="" loading="lazy" />
                <span title={photo.title}>{photo.title}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      {fileError && <p className="wobble-feedback" role="alert">{fileError}</p>}
      <dialog ref={workspace} open aria-label="Photo Jiggle workspace"
        className={`wobble-workspace${controlsOpen ? "" : " wobble-workspace-compact"}`}
        onCancel={(event) => {
          event.preventDefault();
          if (fullscreen) toggleFullscreen();
        }}>
        <section className="wobble-preview" aria-label="Photo preview">
          <div className="wobble-preview-bar">
            <strong>Preview</strong>
            {title && <span title={title}>{title}</span>}
            <div className="wobble-preview-actions">
              <Button type="button" variant="outline" className="wobble-fit-button" disabled={!ready}
                aria-pressed={fitHeight} onClick={() => {
                  setFitHeight((fit) => !fit);
                  setPanMode(false);
                }}>
                <Scaling aria-hidden="true" /> {fitHeight ? "Fit whole photo" : "Fit height"}
              </Button>
              <Button type="button" variant="outline" aria-expanded={controlsOpen}
                aria-controls="jiggle-control-panel"
                onClick={() => fullscreen
                  ? setFullscreenControls((open) => !open)
                  : setInlineControls((open) => !open)}>
                <SlidersHorizontal aria-hidden="true" /> Controls
              </Button>
              <Button ref={fullscreenButton} type="button" variant="outline" size="icon"
                aria-label={fullscreen ? "Exit fullscreen preview" : "Open fullscreen preview"}
                title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={toggleFullscreen}>
                {fullscreen ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
              </Button>
            </div>
          </div>
          <div ref={previewStage} className={`wobble-stage${fitHeight && ready ? " wobble-fit-height" : ""}${fitHeight && panMode ? " wobble-pan-mode" : ""}`}>
            <canvas ref={canvas} hidden={!ready} role="img" aria-label={title} />
            {!ready && (
              <div className="wobble-empty">
                <span className="wobble-mark"><ImagePlus aria-hidden="true" /></span>
                <p role="status">
              {title
                ? status.source === sourceKey && status.state === "error"
                  ? "This image couldn’t be opened. Try another photo."
                  : "Opening image…"
                : gallerySelected
                  ? "Looking for this gallery image. If it’s no longer available, choose a photo."
                  : "Browse the gallery, upload a photo, or drop one here."}
                </p>
              </div>
            )}
          </div>
          {fitHeight && ready && (
            <div className="wobble-swipe-hint">
              <span>{panMode ? "Swipe sideways to see the edges." : painting ? "Drag to paint." : "Tap or drag to jiggle."}</span>
              <Button type="button" variant="outline" aria-pressed={panMode}
                onClick={() => setPanMode((pan) => !pan)}>
                {panMode ? "Done panning" : "Pan photo"}
              </Button>
            </div>
          )}
        </section>
        <section id="jiggle-control-panel" className="wobble-panel" hidden={!controlsOpen} aria-labelledby="jiggle-controls">
          <h2 id="jiggle-controls"><SlidersHorizontal aria-hidden="true" /> Motion controls</h2>
          <label className="wobble-area">
            <span>Effect area <strong>{effectArea}%</strong></span>
            <input type="range" min={MIN_EFFECT_AREA} max={MAX_EFFECT_AREA} value={effectArea} disabled={replaying}
              aria-valuetext={`${effectArea}% of the photo’s shorter side`}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                settings.current.area = value;
                setEffectArea(value);
                try {
                  localStorage.setItem(EFFECT_AREA_KEY, String(value));
                } catch {
                  // Keep the in-page setting when browser storage is unavailable.
                }
              }} />
          </label>
          <label className="wobble-area">
            <span>Strength <strong>{strength}%</strong></span>
            <input type="range" min={10} max={150} value={strength} disabled={replaying}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                settings.current.strength = value;
                setStrength(value);
                saveSlider(STRENGTH_KEY, value);
              }} />
          </label>
          <label className="wobble-area">
            <span>Jiggle time <strong>{jiggleTime.toFixed(1)}×</strong></span>
            <input type="range" min={MIN_JIGGLE_TIME} max={MAX_JIGGLE_TIME} step={JIGGLE_TIME_STEP} value={jiggleTime} disabled={replaying}
              aria-valuetext={`${jiggleTime} times the normal jiggle time`}
              onChange={(event) => {
                const value = event.currentTarget.valueAsNumber;
                settings.current.time = value;
                setJiggleTime(value);
                try {
                  localStorage.setItem(JIGGLE_TIME_KEY, String(value));
                } catch {
                  // Keep the in-page setting when browser storage is unavailable.
                }
              }} />
          </label>
          <fieldset className="wobble-presets" disabled={replaying}>
            <legend>Motion preset</legend>
            <div>
              {(Object.keys(MOTION_PRESETS) as MotionPreset[]).map((value) => (
                <label key={value}>
                  <input type="radio" name="jiggle-preset" checked={preset === value} onChange={() => {
              settings.current.preset = value;
              setPreset(value);
              try {
                localStorage.setItem(MOTION_PRESET_KEY, value);
              } catch {
                // Keep the in-page setting when browser storage is unavailable.
              }
                  }} />
                  <span>{MOTION_PRESETS[value].label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {ready && (
            <div className="wobble-paint-controls">
              <Button type="button" variant={painting ? "default" : "outline"} aria-pressed={painting} disabled={replaying}
                onClick={() => {
                  settings.current.painting = !painting;
                  setPainting(!painting);
                  engine.current?.changeTool();
                }}>
                <Paintbrush aria-hidden="true" />
                {painting ? "Done painting" : "Paint the moving area"}
              </Button>
              {painting && <Button type="button" variant="ghost" onClick={() => engine.current?.clearPaint()}>
                Clear paint
              </Button>}
              {painting && <>
                <Button type="button" variant={erasing ? "default" : "outline"} aria-pressed={erasing}
                  onClick={() => {
                    settings.current.erasing = !erasing;
                    setErasing(!erasing);
                  }}>Eraser</Button>
                <Button type="button" variant="outline" disabled={!canUndo}
                  onClick={() => engine.current?.undoPaint()}>Undo</Button>
                <label className="wobble-area">
                  <span>Brush size <strong>{brushSize}%</strong></span>
                  <input type="range" min={3} max={25} value={brushSize}
                    onChange={(event) => {
                      const value = event.currentTarget.valueAsNumber;
                      settings.current.brushSize = value;
                      setBrushSize(value);
                      saveSlider(BRUSH_SIZE_KEY, value);
                    }} />
                </label>
                <p>Brush over each area you want to move, then select Done painting. One tap or drag moves all painted areas together.</p>
              </>}
              {!painting && <>
                <Button type="button" variant="outline" disabled={!canReplay || exporting}
                  onClick={() => {
                    if (replaying) engine.current?.stopLoop();
                    else engine.current?.replay(true);
                  }}><RotateCcw aria-hidden="true" />{replaying && !exporting ? "Stop replay" : "Replay last gesture"}</Button>
                <Button type="button" variant="outline" disabled={!canReplay || replaying || exporting}
                  className="wobble-primary" onClick={exportReplay}><Download aria-hidden="true" />{exporting ? "Exporting…" : "Export clip"}</Button>
              </>}
            </div>
          )}
          {exportStatus && <p className="wobble-feedback" role="status">{exportStatus}</p>}
        </section>
      </dialog>
    </main>
  );
}
