#!/bin/bash
# hermes-local sandbox image builder: runs once (cloud-init user data) in the first boot of Debian's cloud image,
# turns it into the agent's machine and hands the matching kernel + initrd back on /dev/vdb as a tar stream.
set -eEo pipefail
LOG=/tmp/hermes-build.log
say() { echo "HERMES:$*" > /dev/ttyS0; }
trap 'say "error line $LINENO: $(tail -c 300 $LOG | tr "\n" " ")"; sleep 1; poweroff -f' ERR
export DEBIAN_FRONTEND=noninteractive
PKGS="@PACKAGES@"
say "step packages"
apt-get -o Acquire::Retries=3 update >>$LOG 2>&1
apt-get -o Acquire::Retries=3 install -y --no-install-recommends $PKGS 2>&1 | while read -r line; do
  echo "$line" >>$LOG
  case "$line" in "Setting up "*) say "pkg ${line#Setting up }";; esac
done
say "step user"
groupadd -f wheel
id agent >/dev/null 2>&1 || useradd -m -s /bin/bash -G wheel agent
mkdir -p /opt/hermes /home/agent/work
chown -R agent:wheel /home/agent
echo hermes-sandbox > /etc/hostname
sed -i 's/^127.0.0.1.*/127.0.0.1 localhost hermes-sandbox/' /etc/hosts
cat > /etc/systemd/system/hermes.service <<'U'
[Unit]
Description=Hermes bridge
After=local-fs.target
[Service]
ExecStartPre=-/bin/sh -c 'tar -xf /dev/vdb -C /opt/hermes && exec /bin/sh /opt/hermes/boot.sh'
ExecStart=/usr/bin/python3 /opt/hermes/bridge.py
Restart=always
KillMode=process
[Install]
WantedBy=multi-user.target
U
printf '[Match]\nName=e*\n[Network]\nDHCP=ipv4\n' > /etc/systemd/network/10-hermes.network
rm -f /etc/netplan/*.yaml
systemctl enable systemd-networkd hermes >>$LOG 2>&1
for unit in systemd-networkd-wait-online.service apt-daily.timer apt-daily-upgrade.timer ssh.service ssh.socket man-db.timer e2scrub_all.timer fstrim.timer; do
  systemctl mask "$unit" >>$LOG 2>&1 || true
done
printf 'PS1="\\w \\$ "\nexport LANG=C.UTF-8 EDITOR=nano PIP_BREAK_SYSTEM_PACKAGES=1\nexport PATH=$HOME/.local/bin:$PATH\n' > /etc/profile.d/hermes.sh
touch /etc/cloud/cloud-init.disabled
apt-get clean
say "step kernel"
KERNEL=$(ls /boot/vmlinuz-* 2>>$LOG | sort -V | tail -1)
mkdir -p /tmp/boot
cp "$KERNEL" /tmp/boot/vmlinuz 2>>$LOG
cp "/boot/initrd.img-${KERNEL#/boot/vmlinuz-}" /tmp/boot/initrd.img 2>>$LOG
tar -C /tmp/boot -cf /dev/vdb vmlinuz initrd.img
sync
say "done"
sleep 0.5
poweroff
