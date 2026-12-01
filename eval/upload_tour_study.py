import argparse
import json
from pathlib import Path
from random import SystemRandom
from statistics import median


FIXTURE_REVISION = "47b900db3d975c63a4fe8af79e3147d3c4fa8874"
TIMEOUT_SECONDS = 180
GROUPS = ("control", "tour")


def prepare(path, app_revision, per_group):
    if per_group < 1:
        raise ValueError("Each group needs at least one participant.")
    allocation = list(GROUPS) * per_group
    SystemRandom().shuffle(allocation)
    study = {
        "app_revision": app_revision,
        "fixture_revision": FIXTURE_REVISION,
        "attempts": {
            f"P{index:02}": {"group": group, "outcome": None, "elapsed_seconds": None}
            for index, group in enumerate(allocation, 1)
        },
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        output.write(json.dumps(study, indent=2) + "\n")
    return study


def record(path, study, participant, result):
    attempt = study["attempts"].get(participant)
    if attempt is None:
        raise ValueError(f"No assignment for {participant}.")
    outcome = "timeout" if result == "timeout" else "completed"
    seconds = TIMEOUT_SECONDS if outcome == "timeout" else float(result)
    if not 0 < seconds <= TIMEOUT_SECONDS:
        raise ValueError(f"Completion time must be greater than 0 and at most {TIMEOUT_SECONDS} seconds.")
    observation = {"outcome": outcome, "elapsed_seconds": seconds}
    if attempt["outcome"] is not None:
        if all(attempt[key] == value for key, value in observation.items()):
            return
        raise ValueError(f"An observation already exists for {participant}.")
    attempt.update(observation)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(study, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def summarize(study):
    attempts = study["attempts"].values()
    pending = sum(attempt["outcome"] is None for attempt in attempts)
    if pending:
        raise ValueError(f"Waiting for {pending} timed observation(s).")
    result = {key: study[key] for key in ("app_revision", "fixture_revision")}
    for group in GROUPS:
        rows = [attempt for attempt in attempts if attempt["group"] == group]
        completed = [row["elapsed_seconds"] for row in rows if row["outcome"] == "completed"]
        result[group] = {
            "size": len(rows),
            "completion_rate": len(completed) / len(rows),
            "median_completion_seconds": median(completed) if completed else None,
            "timeouts": sum(row["outcome"] == "timeout" for row in rows),
        }
    return result


def main():
    parser = argparse.ArgumentParser(description="Record the upload tour usability pilot.")
    commands = parser.add_subparsers(dest="command", required=True)
    setup = commands.add_parser("prepare")
    setup.add_argument("path", type=Path)
    setup.add_argument("app_revision")
    setup.add_argument("--per-group", type=int, default=5)
    entry = commands.add_parser("record")
    entry.add_argument("path", type=Path)
    entry.add_argument("participant")
    entry.add_argument("result", help="Elapsed completion seconds or 'timeout'.")
    commands.add_parser("summary").add_argument("path", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "prepare":
            prepare(args.path, args.app_revision, args.per_group)
        else:
            study = json.loads(args.path.read_text(encoding="utf-8"))
            if args.command == "record":
                record(args.path, study, args.participant, args.result)
            else:
                print(json.dumps(summarize(study), indent=2))
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
