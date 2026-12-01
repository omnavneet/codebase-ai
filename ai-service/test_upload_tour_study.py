import json
import sys
from collections import Counter
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from eval.upload_tour_study import prepare, record, summarize


def test_prepare_assigns_equal_groups_without_observations(tmp_path):
    path = tmp_path / "study.json"
    study = prepare(path, "app-revision", 5)

    assert Counter(row["group"] for row in study["attempts"].values()) == {"control": 5, "tour": 5}
    with pytest.raises(ValueError, match="Waiting for 10"):
        summarize(study)
    with pytest.raises(FileExistsError):
        prepare(path, "app-revision", 5)
    assert json.loads(path.read_text(encoding="utf-8")) == study


def test_record_summarizes_only_timed_completions_in_median(tmp_path):
    path = tmp_path / "study.json"
    study = prepare(path, "app-revision", 3)
    completion_times = iter(("20", "40", "timeout"))
    for participant, row in study["attempts"].items():
        result = next(completion_times) if row["group"] == "tour" else "timeout"
        record(path, study, participant, result)

    result = summarize(json.loads(path.read_text(encoding="utf-8")))
    assert result["control"] == {
        "size": 3, "completion_rate": 0, "median_completion_seconds": None, "timeouts": 3,
    }
    assert result["tour"] == {
        "size": 3, "completion_rate": 2 / 3, "median_completion_seconds": 30, "timeouts": 1,
    }


def test_record_rejects_invalid_times_and_does_not_overwrite_observations(tmp_path):
    path = tmp_path / "study.json"
    study = prepare(path, "app-revision", 1)

    for result in ("181", "0", "nan"):
        with pytest.raises(ValueError, match="Completion time"):
            record(path, study, "P01", result)
    record(path, study, "P01", "180")
    record(path, study, "P01", "180")
    with pytest.raises(ValueError, match="already exists"):
        record(path, study, "P01", "timeout")
    assert json.loads(path.read_text(encoding="utf-8"))["attempts"]["P01"]["outcome"] == "completed"
