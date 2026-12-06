"""Guard the HACS integration payload, not just the root development files."""
import json
from pathlib import Path

ROOT=Path(__file__).parents[1]

def test_hacs_package_contains_runtime_files_and_identical_card():
    package=ROOT/'custom_components'/'rdn_tehnika'
    manifest=json.loads((package/'manifest.json').read_text())
    hacs=json.loads((ROOT/'hacs.json').read_text())
    assert hacs['content_in_root'] is False
    assert manifest['domain']==package.name
    assert manifest['config_flow'] is True
    for name in ['__init__.py','api.py','sensor.py','config_flow.py','frontend.py','const.py','strings.json','translations/uk.json','translations/en.json']:
        assert (package/name).is_file(),name
    assert (package/'www'/'rdn-tehnika-card.js').read_bytes()==(ROOT/hacs['filename']).read_bytes()
    version=manifest['version']
    assert f"const VERSION = '{version}';" in (ROOT/hacs['filename']).read_text()
    assert f'VERSION = "{version}"' in (package/'const.py').read_text()
