"""Timetable ingestion, normalization and frequency engine for Seoul Metro Explorer.

Pipeline (see TIMETABLE_PIPELINE.md):

    source files ──► schema.detect_schema ──► normalizers.* ──► TimetableRecord (unified model)
                                                    │                  │
                                              stations.Registry   frequency.FrequencyEngine
                                              (code → ko → en →        │
                                               alias matching)         ▼
                                                              train-intervals.js
                                                              timetable-coverage.js
                                                              reports/*

Nothing in this package fabricates, interpolates or estimates timetable values.
Records that cannot be used are never dropped silently: they are written to the
validation report with a reason code.
"""
