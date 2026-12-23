"""Entry point: blender -b -P blender/build.py -- <asset script> [...]"""
import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
for name in sys.argv[sys.argv.index("--") + 1:]:
    importlib.import_module(name)
