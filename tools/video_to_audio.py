"""Extract MP3 audio from videos in a folder using FFmpeg."""

import argparse
from collections import Counter
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory


VIDEO_EXTENSIONS = {
    ".3gp", ".avi", ".flv", ".m2ts", ".m4v", ".mkv", ".mov", ".mp4",
    ".mpeg", ".mpg", ".mts", ".ts", ".vob", ".webm", ".wmv",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="Folder containing videos")
    parser.add_argument("-o", "--output", type=Path, help="Output folder (default: audio inside the input folder)")
    parser.add_argument("-r", "--recursive", action="store_true", help="Include subfolders and preserve their layout")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing MP3 files")
    args = parser.parse_args()

    folder = args.folder.resolve()
    if not folder.is_dir():
        parser.error(f"Folder does not exist: {folder}")
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        parser.error("FFmpeg is required. Install it and make sure ffmpeg is on PATH.")

    output = args.output.resolve() if args.output else folder / "audio"
    entries = folder.rglob("*") if args.recursive else folder.iterdir()
    videos = sorted(path for path in entries if path.suffix.lower() in VIDEO_EXTENSIONS and path.is_file())
    if not videos:
        print(f"No supported videos found in {folder}")
        return 0

    # Reserve the plain MP3 names so same-stem videos can use their full names.
    relative_paths = [video.relative_to(folder) for video in videos]
    counts = Counter(str(path.with_suffix(".mp3")).casefold() for path in relative_paths)
    reserved = set(counts)
    converted = skipped = failed = 0

    for index, (video, relative) in enumerate(zip(videos, relative_paths), start=1):
        destination = relative.with_suffix(".mp3")
        if counts[str(destination).casefold()] > 1:
            destination = relative.with_name(f"{relative.name}.mp3")
            suffix = 2
            while str(destination).casefold() in reserved:
                destination = relative.with_name(f"{relative.name}.{suffix}.mp3")
                suffix += 1
            reserved.add(str(destination).casefold())
        destination = output / destination

        print(f"[{index}/{len(videos)}] {relative}", flush=True)
        if destination.exists() and not args.overwrite:
            print("  Skipped: MP3 already exists.")
            skipped += 1
            continue

        try:
            destination.parent.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=destination.parent) as temporary:
                pending = Path(temporary) / "audio.mp3"
                result = subprocess.run(
                    [ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error",
                     "-i", str(video), "-map", "0:a:0", "-c:a", "libmp3lame",
                     "-q:a", "2", str(pending)],
                    capture_output=True, text=True, errors="replace",
                )
                if result.returncode:
                    print(f"  Failed: {result.stderr.strip() or 'FFmpeg exited with an error.'}")
                    failed += 1
                    continue
                pending.replace(destination)
        except OSError as error:
            print(f"  Failed: {error}")
            failed += 1
            continue

        print(f"  Saved: {destination}")
        converted += 1

    print(f"\nConverted: {converted} | Skipped: {skipped} | Failed: {failed}")
    return int(failed > 0)


if __name__ == "__main__":
    raise SystemExit(main())
