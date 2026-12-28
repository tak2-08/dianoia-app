#!/bin/sh
# hermes-local sandbox: applies the settings of this start (kernel command line). Run by hermes.service.
word() { sed -n "s/.*\bhermes\.$1=\([^ ]*\).*/\1/p" /proc/cmdline; }
# A bigger disk chosen in the app: grow the partition and file system into it.
command -v growpart >/dev/null && growpart /dev/vda 1 >/dev/null 2>&1 && resize2fs /dev/vda1 >/dev/null 2>&1
# Compressed swap in RAM: a 1 GB machine behaves like ~1.5 GB and overflow never touches the Windows disk.
if modprobe -q zram 2>/dev/null && [ -e /sys/block/zram0/disksize ] && ! grep -q zram0 /proc/swaps; then
  echo 768M > /sys/block/zram0/disksize && mkswap /dev/zram0 >/dev/null && swapon -p 100 /dev/zram0
  echo 100 > /proc/sys/vm/swappiness
fi
# Administrator rights for the agent, as chosen in the app.
if [ "$(word admin)" = 0 ]; then
  rm -f /etc/sudoers.d/agent
else
  printf 'Defaults env_keep += "http_proxy https_proxy no_proxy HTTP_PROXY HTTPS_PROXY NO_PROXY"\n%%wheel ALL=(ALL) NOPASSWD: ALL\n' > /etc/sudoers.d/agent
  chmod 440 /etc/sudoers.d/agent
fi
# The internet goes through the proxy on the host; the machine has no other way out.
if [ "$(word internet)" = 0 ]; then
  rm -f /etc/apt/apt.conf.d/95hermes /etc/profile.d/hermes-proxy.sh
else
  printf 'Acquire::http::Proxy "http://127.0.0.1:3128";\nAcquire::https::Proxy "http://127.0.0.1:3128";\nAcquire::http::Pipeline-Depth "0";\n' > /etc/apt/apt.conf.d/95hermes
  printf 'export http_proxy=http://127.0.0.1:3128 https_proxy=http://127.0.0.1:3128 HTTP_PROXY=http://127.0.0.1:3128 HTTPS_PROXY=http://127.0.0.1:3128 no_proxy=localhost,127.0.0.1\n' > /etc/profile.d/hermes-proxy.sh
fi
exit 0
