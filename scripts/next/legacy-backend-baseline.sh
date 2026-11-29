#!/bin/sh
# Exercise the committed build against fresh Testcontainers. No legacy resource tree is mounted.
set -eu
root=$(git rev-parse --show-toplevel)
run=$(mktemp -d "${TMPDIR:-/tmp}/ctnext-maven.XXXXXX")
printf 'Build and reports: %s\n' "$run"
cp "$root/backend/pom.xml" "$run/pom.xml"
mkdir -p "$run/src/main/resources" "$run/src/test"
ln -s "$root/backend/src/main/java" "$run/src/main/java"
ln -s "$root/backend/src/test/java" "$run/src/test/java"
ln -s "$root/backend/src/test/resources" "$run/src/test/resources"
ln -s "$root/backend/src/main/resources/db" "$run/src/main/resources/db"
ln -s "$root/backend/src/main/resources/application.yaml" "$run/src/main/resources/application.yaml"
cd "$root/backend"
exec env -i HOME="$HOME" PATH="$PATH" JAVA_HOME="${JAVA_HOME:?Select JDK 21}" \
  DOCKER_HOST="${DOCKER_HOST:-unix:///var/run/docker.sock}" \
  TESTCONTAINERS_REUSE_ENABLE=false SPRING_PROFILES_ACTIVE=test \
  ./mvnw -o -B -ntp -f "$run/pom.xml" test
