import importlib.util
from pathlib import Path
import sys


# add src and inc to import path
# (this file itself stays in test folder for bootstrap)
HERE = Path(__file__).resolve().parent
SRC = (HERE / "../src").resolve()
INC = (HERE / "../LLHF-inc").resolve()
sys.path[:0] = [str(SRC), str(INC)]


# manually pass src filenames (possibly non-python module naming convention)
# then import src module as llhf_SolutionXXXX and export class SolutionXXXX
def normalize_src_path(filename: str, class_name: str) -> type:
    module_name = f"llhf_{class_name}"
    spec = importlib.util.spec_from_file_location(module_name, SRC / filename)
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load solution file {filename}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
    return getattr(module, class_name)
