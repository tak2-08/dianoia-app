import pytest

from tools.sandbox import netproxy


@pytest.mark.parametrize("host", ["127.0.0.1", "localhost", "10.0.2.2", "192.168.0.1", "172.20.1.1", "169.254.169.254",
                                  "100.100.1.1", "::1", "::ffff:127.0.0.1", "0.0.0.0"])
def test_this_pc_and_home_network_are_refused(host):
    with pytest.raises((PermissionError, OSError)):
        netproxy.public_address(host, 80)


def test_public_address_is_accepted():
    assert netproxy.public_address("1.1.1.1", 443)[4][0] == "1.1.1.1"


def test_parse_connect_and_plain_requests():
    assert netproxy.parse(b"CONNECT example.com:443 HTTP/1.1\r\nHost: x") == ("example.com", 443, b"")
    host, port, first = netproxy.parse(b"GET http://deb.debian.org/debian/x?a=1 HTTP/1.1\r\nHost: deb.debian.org\r\n"
                                       b"Proxy-Connection: keep-alive\r\nConnection: keep-alive")
    assert (host, port) == ("deb.debian.org", 80)
    assert first == b"GET /debian/x?a=1 HTTP/1.1\r\nHost: deb.debian.org\r\nConnection: close\r\n\r\n"
    with pytest.raises(ValueError):
        netproxy.parse(b"GET ftp://x/ HTTP/1.1")
