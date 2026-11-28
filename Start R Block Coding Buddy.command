#!/bin/bash
# macOS: double-click to start R Block Coding Buddy. The real work is in start.py.
cd "$(dirname "$0")" || exit 1

if command -v python3 >/dev/null 2>&1; then
  python3 start.py "$@"
  status=$?
else
  echo "Python 3.10 or newer is needed: https://www.python.org/downloads/"
  status=1
fi

if [ "$status" -ne 0 ]; then
  read -n 1 -s -r -p "Press any key to close..."
fi
exit "$status"
