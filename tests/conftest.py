"""Use loopback in isolated HA tests instead of enumerating host adapters."""
from unittest.mock import patch
import pytest

@pytest.fixture(autouse=True)
def loopback_source_ip():
    with patch('homeassistant.components.http.async_get_source_ip', return_value='127.0.0.1'):
        yield
