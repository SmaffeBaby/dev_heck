#!/usr/bin/python3
import re
import socket
import sys


if len(sys.argv) != 2 or not re.fullmatch(r"[a-f0-9]{40}", sys.argv[1]):
    sys.exit("Expected a complete Git commit SHA")

username = sys.stdin.readline(41).removesuffix("\n")
token = sys.stdin.readline(513).removesuffix("\n")
if not re.fullmatch(r"[a-zA-Z0-9-]{1,39}", username) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,512}", token):
    sys.exit("Expected GitHub registry credentials on standard input")

with socket.socket(socket.AF_UNIX) as connection:
    connection.connect("/run/dev-check-deploy.sock")
    connection.sendall(f"{sys.argv[1]}\n{username}\n{token}\n".encode("ascii"))
    connection.shutdown(socket.SHUT_WR)
    last = b""
    for line in connection.makefile("rb"):
        sys.stdout.buffer.write(line)
        sys.stdout.buffer.flush()
        last = line

match = re.fullmatch(rb"DEV_CHECK_DEPLOY_EXIT=([0-9]{1,3})\n", last)
sys.exit(int(match.group(1)) if match else 1)
