"""What the notebook's side panels ask a Python kernel: the variables in memory, a page of a data
frame with its column statistics, and data frames shown as interactive tables. The kernel service
runs these quietly (nothing in the cell's output or history) and reads the answer from a file."""
from __future__ import annotations

import json
import math
import sys
from typing import Any

TABLE_MIME = "application/vnd.dss.table+json"
PREVIEW_ROWS = 100


def _user_ns() -> dict[str, Any]:
    try:
        from IPython import get_ipython
        ip = get_ipython()
        return ip.user_ns if ip is not None else {}
    except Exception:  # noqa: BLE001
        return {}


def _plain(v: Any) -> Any:
    """A JSON-safe value (NaN and infinities become None, timestamps text)."""
    if v is None:
        return None
    if isinstance(v, bool):
        return v
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        return None if math.isnan(v) or math.isinf(v) else v
    try:
        import numpy as np
        if isinstance(v, np.generic):
            return _plain(v.item())
    except Exception:  # noqa: BLE001, S110 -- best effort; a message here would show in the user's cell
        pass
    try:
        import pandas as pd
        if v is pd.NaT or (not isinstance(v, (list, dict, str)) and pd.isna(v)):
            return None
    except Exception:  # noqa: BLE001, S110 -- best effort; a message here would show in the user's cell
        pass
    if isinstance(v, (str, list, dict)):
        return v
    return str(v)


def _kind(obj: Any) -> str:
    mod = type(obj).__module__.split(".")[0]
    name = type(obj).__name__
    if name in ("DataFrame", "LazyFrame") or (name == "Series" and mod in ("pandas", "polars")):
        return "table"
    if isinstance(obj, bool):
        return "boolean"
    if isinstance(obj, (int, float)) or (mod == "numpy" and name.startswith(("int", "float"))):
        return "number"
    if isinstance(obj, str):
        return "text"
    if mod == "numpy" and name == "ndarray":
        return "array"
    if isinstance(obj, (list, tuple, set, dict)):
        return "collection"
    if mod in ("sklearn", "xgboost", "lightgbm", "catboost", "statsmodels") or hasattr(obj, "predict"):
        return "model"
    if mod == "matplotlib" or mod == "plotly":
        return "chart"
    return "other"


def _frame(obj: Any):
    """A pandas DataFrame for a DataFrame or Series (polars converted), else None."""
    try:
        import pandas as pd
    except Exception:  # noqa: BLE001
        return None
    if isinstance(obj, pd.DataFrame):
        return obj
    if isinstance(obj, pd.Series):
        return obj.to_frame(name=obj.name if obj.name is not None else "value")
    if type(obj).__module__.startswith("polars") and hasattr(obj, "to_pandas"):
        try:
            return obj.to_pandas()
        except Exception:  # noqa: BLE001
            return None
    return None


def variables() -> list[dict[str, Any]]:
    """The user's variables: name, kind, type, shape or length, and a short preview."""
    out = []
    for name, obj in list(_user_ns().items()):
        if name.startswith("_") or name in ("In", "Out", "exit", "quit", "get_ipython", "studio"):
            continue
        mod = type(obj).__module__
        if mod == "builtins" and type(obj).__name__ in ("module", "function", "builtin_function_or_method", "type"):
            continue
        if type(obj).__name__ in ("module",) or callable(obj) and not hasattr(obj, "predict"):
            continue
        kind = _kind(obj)
        rec: dict[str, Any] = {"name": name, "kind": kind, "type": type(obj).__name__}
        try:
            df = _frame(obj) if kind == "table" else None
            if df is not None:
                rec["shape"] = [int(df.shape[0]), int(df.shape[1])]
                rec["memory"] = int(df.memory_usage(deep=False).sum())
                rec["preview"] = ", ".join(map(str, list(df.columns)[:6])) + ("…" if df.shape[1] > 6 else "")
            elif kind == "array":
                rec["shape"] = list(obj.shape)
                rec["preview"] = str(obj.dtype)
            elif kind == "collection":
                rec["shape"] = [len(obj)]
                rec["preview"] = repr(obj)[:80]
            else:
                rec["preview"] = repr(obj)[:80]
        except Exception as err:  # noqa: BLE001
            rec["preview"] = f"({type(err).__name__})"
        out.append(rec)
    return out[:300]


def _column(df, name) -> dict[str, Any]:
    s = df[name]
    import pandas as pd
    rec: dict[str, Any] = {"name": str(name), "dtype": str(s.dtype)}
    missing = int(s.isna().sum())
    rec["missing"] = missing
    try:
        rec["distinct"] = int(s.nunique(dropna=True))
    except TypeError:
        rec["distinct"] = None
    if pd.api.types.is_bool_dtype(s):
        rec["kind"] = "boolean"
    elif pd.api.types.is_numeric_dtype(s):
        rec["kind"] = "number"
        v = s.dropna()
        if len(v):
            rec.update(min=_plain(v.min()), max=_plain(v.max()), mean=_plain(float(v.mean())), median=_plain(float(v.median())))
            # A small histogram for the column header.
            try:
                import numpy as np
                counts, _ = np.histogram(v.astype(float), bins=min(16, max(1, rec["distinct"] or 1)))
                rec["bins"] = [int(c) for c in counts]
            except Exception:  # noqa: BLE001, S110 -- best effort; a message here would show in the user's cell
                pass
            if (rec["distinct"] or 0) <= 10:  # a few values (0/1, ratings): their counts say more than a histogram
                top = v.value_counts().head(5)
                rec["top"] = [{"value": str(_plain(k)), "count": int(c)} for k, c in top.items()]
    elif pd.api.types.is_datetime64_any_dtype(s):
        rec["kind"] = "date"
        v = s.dropna()
        if len(v):
            rec.update(min=str(v.min()), max=str(v.max()))
    else:
        rec["kind"] = "text"
        try:
            top = s.astype(str)[s.notna()].value_counts().head(3)
            rec["top"] = [{"value": str(k), "count": int(c)} for k, c in top.items()]
        except Exception:  # noqa: BLE001, S110 -- best effort; a message here would show in the user's cell
            pass
    return rec


def page(obj: Any, offset: int = 0, limit: int = PREVIEW_ROWS, sort: str | None = None, desc: bool = False,
         search: str | None = None) -> dict[str, Any]:
    """Rows offset…offset+limit of a table (sorted and searched on the whole table), with every column's facts."""
    df = _frame(obj)
    if df is None:
        raise TypeError("Not a table.")
    view = df
    if search:
        q = str(search).lower()
        mask = view.astype(str).apply(lambda col: col.str.lower().str.contains(q, regex=False, na=False)).any(axis=1)
        view = view[mask]
    if sort is not None and sort in map(str, view.columns):
        col = next(c for c in view.columns if str(c) == sort)
        view = view.sort_values(col, ascending=not desc, na_position="last", kind="mergesort")
    total = int(view.shape[0])
    rows = view.iloc[max(0, offset): max(0, offset) + max(1, min(limit, 1000))]
    index_named = rows.index.name is not None or not isinstance(rows.index, __import__("pandas").RangeIndex)
    records = [[_plain(v) for v in row] for row in rows.itertuples(index=False, name=None)]
    return {
        "columns": [_column(df, c) for c in df.columns[:200]],
        "rows": records,
        "index": [_plain(i) for i in rows.index] if index_named else None,
        "indexName": str(rows.index.name) if rows.index.name is not None else None,
        "total": total, "allRows": int(df.shape[0]), "offset": int(offset),
    }


def write(path: str, what: str, **kw: Any) -> None:
    """Called quietly by the kernel service: the answer goes to a file it reads."""
    try:
        if what == "variables":
            body: Any = {"variables": variables()}
        elif what == "frame":
            ns = _user_ns()
            name = kw.pop("name")
            if name not in ns:
                raise NameError(f"There is no variable called {name}.")
            body = page(ns[name], **kw)
        else:
            raise ValueError(what)
        result = {"ok": True, **body}
    except Exception as err:  # noqa: BLE001
        result = {"ok": False, "error": f"{type(err).__name__}: {err}"}
    with open(path, "w") as f:
        json.dump(result, f, default=str)


def _table_bundle(obj: Any, include=None, exclude=None):
    """A data frame's interactive-table form, next to its usual HTML (so .ipynb files stay portable)."""
    try:
        data = page(obj, 0, PREVIEW_ROWS)
        return {TABLE_MIME: data}
    except Exception:  # noqa: BLE001
        return None


def _chart_style(ip) -> None:
    """Charts that look finished without any styling code: sharp on high-resolution screens, no box,
    a light grid, the studio's blue first, and a see-through background with mid-grey text so the
    same chart reads well in light and dark mode (and on a slide). A cell can still change any of it."""
    try:
        ip.run_line_magic("config", "InlineBackend.figure_formats = ['retina']")
        import matplotlib as mpl
        mpl.rcParams.update({
            "figure.figsize": (8, 4.2), "figure.dpi": 72, "axes.spines.top": False, "axes.spines.right": False,
            "axes.grid": True, "grid.alpha": 0.25, "grid.linewidth": 0.8, "axes.axisbelow": True,
            "axes.titleweight": "semibold", "axes.titlesize": 13, "axes.titlelocation": "left", "axes.titlepad": 12,
            "figure.facecolor": "none", "axes.facecolor": "none", "savefig.facecolor": "none", "savefig.transparent": True,
            "text.color": "#8a8a8e", "axes.titlecolor": "#8a8a8e", "axes.labelcolor": "#8a8a8e", "xtick.color": "#8a8a8e", "ytick.color": "#8a8a8e",
            "axes.edgecolor": "#8a8a8e", "grid.color": "#8a8a8e", "legend.labelcolor": "#8a8a8e",
            "font.size": 11, "legend.frameon": False, "patch.edgecolor": "none",
            "axes.prop_cycle": mpl.cycler(color=["#0a84ff", "#30d158", "#ff9f0a", "#bf5af2", "#ff375f", "#40c8e0", "#5e5ce6", "#ffd60a"]),
        })
    except Exception:  # noqa: BLE001, S110 -- best effort; a message here would show in the user's cell
        pass


def install() -> None:
    """Show pandas data frames and series as the notebook's interactive table."""
    try:
        from IPython import get_ipython
        ip = get_ipython()
        if ip is None:
            return
        _chart_style(ip)
        import pandas as pd
        fmt = ip.display_formatter.mimebundle_formatter
        fmt.for_type(pd.DataFrame, _table_bundle)
        fmt.for_type(pd.Series, _table_bundle)
    except Exception:  # noqa: BLE001
        print("studio: interactive tables unavailable", file=sys.stderr)
