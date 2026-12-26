#!/usr/bin/env bash
# EventEase Pro - start script (macOS / Linux)
set -e
cd "$(dirname "$0")"

echo "Compiling Java backend..."
mkdir -p out
javac -d out src/com/eventease/*.java

echo "Starting server on http://localhost:8080  (Ctrl+C to stop)"
java -cp out com.eventease.Main 8080
