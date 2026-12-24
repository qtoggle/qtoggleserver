import logging

from qtoggleserver import persist


async def test_values_stay_out_of_the_log(mock_persist_driver, caplog):
    """Records may hold passwords, such as those in the params of peripherals."""

    record = {"params": {"password": "secret1"}}
    with caplog.at_level(logging.DEBUG):
        id_ = await persist.insert("things", record)
        await persist.update("things", record, {"id": id_})
        await persist.replace("things", id_, record)
        await persist.set_value("thing", "secret1")

    assert "replacing record" in caplog.text and "params" in caplog.text
    assert "secret1" not in caplog.text
