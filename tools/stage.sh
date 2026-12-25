#!/usr/bin/env bash
# tools/stage.sh COMMAND...   runs it with a private Sway of its own (R9700), never Ben's desk
here=$HOME/Dev/nexus/blazing-st/tests
source "$here/private-stage.sh"
stage_up phosphor-web-stage || exit 1
trap 'stage_down phosphor-web-stage' EXIT
swaymsg output HEADLESS-1 resolution 1440x900 >/dev/null
STAGE=1 "$@"
