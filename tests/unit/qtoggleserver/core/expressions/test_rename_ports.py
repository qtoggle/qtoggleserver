import pytest

from qtoggleserver.core import expressions
from qtoggleserver.core.expressions import EvalContext, Role
from qtoggleserver.core.expressions.exceptions import ExpressionParseError
from qtoggleserver.core.references import Renames


NEW_IDS = {"a.x": "b.x", "a.b.x": "a.x"}


@pytest.mark.parametrize(
    "old, new",
    [
        ("$a.x", "$b.x"),
        ("$a.x?", "$b.x?"),
        ("$a.x!", "$b.x!"),
        ("$a.x:enabled", "$b.x:enabled"),
        ("ADD($a.x, MUL($a.x, 2), $other)", "ADD($b.x, MUL($b.x, 2), $other)"),
        ("ADD($a.x,$a.b.x)", "ADD($b.x, $a.x)"),  # each one only once
        ("ADD($a.x1, $c.a.x, $a)", None),
        ("ADD($, #a:x)", None),
        ("$a.x(", ExpressionParseError),
        ("BROKEN($other", None),
    ],
)
def test_rename(old, new):
    if new is ExpressionParseError:
        with pytest.raises(new):
            expressions.replace_references(old, Renames(NEW_IDS), Role.VALUE)
    else:
        assert expressions.replace_references(old, Renames(NEW_IDS), Role.VALUE) == (new or old)


def test_port_reference(mocker):
    mocker.patch("qtoggleserver.core.history.is_enabled", return_value=True)
    mocker.patch.object(expressions.various.HistoryFunction, "ENABLED", True)

    assert expressions.replace_references("HISTORY(@a.x, 0, 1)", Renames(NEW_IDS), Role.VALUE) == "HISTORY(@b.x, 0, 1)"


async def test_deps_and_state(mock_num_port1, mock_num_port2):
    """Should depend on the new port, and keep what functions remember."""

    expression = expressions.parse("nid2", "ACC($old, 0)", Role.VALUE)
    assert expression.get_deps() == {"$old"}
    str(expression)

    assert expression.replace_references(Renames({"old": "nid1"}))

    assert expression.get_deps() == {"$nid1"}
    assert str(expression) == "ACC($nid1, 0)"
    assert await expression.eval(EvalContext(port_values={"nid1": 3})) is not None


async def test_running_function(mock_num_port1, mocker):
    expression = expressions.parse("nid2", "HELD($nid1, 1, 1000)", Role.VALUE)
    assert not await expression.eval(EvalContext(port_values={"nid1": 1}, now_ms=1000))

    expression.replace_references(Renames({"nid1": "new"}))
    mocker.patch("qtoggleserver.core.ports.get", return_value=mock_num_port1)

    assert await expression.eval(EvalContext(port_values={"new": 1}, now_ms=2500))


@pytest.mark.parametrize(
    "old, new",
    [
        ("#a:uptime", "#b:uptime"),
        ("ADD(#a:uptime, $a.x, #ab:uptime, #:a)", "ADD(#b:uptime, $b.x, #ab:uptime, #:a)"),
        ("ADD($a, $c.a:tag)", None),  # ports, one of which has the name of the slave
        ("#:a", None),
    ],
)
def test_slave_names(old, new):
    renames = Renames(port_ids={"a.x": "b.x"}, slave_names={"a": "b"})
    assert expressions.replace_references(old, renames, Role.VALUE) == (new or old)
