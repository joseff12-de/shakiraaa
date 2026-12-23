#!/usr/bin/env bash
# Serialise memory-hungry jobs on the 8 GB box: tools/heavy.sh blender <cmd...> (2 slots) | tools/heavy.sh chrome <cmd...> (2 slots)
kind=$1; shift
while :; do
  for i in 1 2; do
    exec 9>"/home/murmur/.lock-$kind-$i"
    if flock -n 9; then "$@"; exit $?; fi
  done
  sleep 1
done
