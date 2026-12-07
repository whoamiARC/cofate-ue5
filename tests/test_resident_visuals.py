from backend.resident_visuals import distinct_appearances


def test_duplicate_slots_get_distinct_faces_without_stealing_a_selected_face():
    agents = [{"appearance": look} for look in (0, 0, 1, 5)]
    assert list(distinct_appearances(agents)) == [0, 2, 1, 5]
    assert [agent["appearance"] for agent in agents] == [0, 0, 1, 5]


def test_alternates_stay_within_the_selected_presentation():
    agents = [{"appearance": look} for look in (5, 5, 5, 5)]
    assert list(distinct_appearances(agents)) == [5, 4, 6, 7]
