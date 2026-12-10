#!/usr/bin/env bash
set -euo pipefail

decode_url_field() {
  local target="$1" encoded="$2"
  local invalid_escape='%([^0-9a-fA-F]|$)|%[0-9a-fA-F]([^0-9a-fA-F]|$)|%00'
  [[ ! "$encoded" =~ $invalid_escape ]] || {
    printf '%s\n' 'Invalid percent escape in development connection URL.' >&2
    exit 1
  }
  encoded="${encoded//\\/\\\\}"
  printf -v "$target" '%b' "${encoded//%/\\x}"
}

read_connection_url() {
  local name="$1" scheme="$2" value="${!1}"
  local pattern="^$scheme://([^:/?#@]+):([^/?#@]+)@([^/?#@]+)(/([^?#]*))?([?][^#]*)?$"
  [[ "$value" =~ $pattern ]] || {
    printf 'Expected a development %s URL with username and password in %s.\n' "$scheme" "$name" >&2
    exit 1
  }
  local encoded_user="${BASH_REMATCH[1]}"
  local encoded_password="${BASH_REMATCH[2]}"
  local encoded_path="${BASH_REMATCH[5]}"
  decode_url_field username "$encoded_user"
  decode_url_field password "$encoded_password"
  decode_url_field path "$encoded_path"
}

case "$1" in
  postgres)
    read_connection_url NOTIFICATION_SERVICE_DB postgresql
    export POSTGRES_USER="$username" POSTGRES_PASSWORD="$password" POSTGRES_DB="${path:-$username}"
    ;;
  rabbitmq-server)
    read_connection_url RABBITMQ_CONNECTION_URL amqp
    export RABBITMQ_DEFAULT_USER="$username" RABBITMQ_DEFAULT_PASS="$password" RABBITMQ_DEFAULT_VHOST="${path:-/}"
    ;;
  *)
    printf '%s\n' 'Expected postgres or rabbitmq-server.' >&2
    exit 1
    ;;
esac

exec docker-entrypoint.sh "$@"
