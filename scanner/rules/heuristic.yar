rule Gizlet_Linux_ReverseShell_DevTcp {
  meta:
    description = "Shell redirection to /dev/tcp or /dev/udp"
    severity = "review"
  strings:
    // Require concrete host/port segments so GNU Bash's built-in `/dev/tcp/*/*` and `/dev/udp/*/*`
    // fnmatch literals inside /usr/bin/bash do not false-positive.
    $net = /\/dev\/(tcp|udp)\/[\x21-\x29\x2b-\x2e\x30-\x7e]{1,128}\/[\x21-\x29\x2b-\x2e\x30-\x7e]{1,32}/ ascii
  condition:
    $net
}

rule Gizlet_Linux_Netcat_Exec {
  meta:
    description = "Netcat executing a shell"
    severity = "review"
  strings:
    $a = /\bnc(\.traditional|\.openbsd)?\s+[^\n]{0,80}-e\s+\/bin\/(ba)?sh/ ascii
  condition:
    $a
}

rule Gizlet_Linux_RemotePipeShell {
  meta:
    description = "Downloads and pipes remote content straight into a shell"
    severity = "review"
  strings:
    $a = /\b(curl|wget)\s+[^\n]{0,160}\|\s*(sudo\s+)?(ba)?sh\b/ ascii
  condition:
    $a
}

rule Gizlet_Credential_Access {
  meta:
    description = "Suspicious access to SSH keys, Gizlet device credentials, or browser secrets"
    severity = "review"
  strings:
    $ssh = ".ssh/id_rsa" ascii
    $ed = ".ssh/id_ed25519" ascii
    $tok = "discord/Local Storage/leveldb" ascii
    $keychain = "security find-generic-password" ascii
  condition:
    any of them
}

rule Gizlet_Crypto_Miner_Pool {
  meta:
    description = "Stratum mining pool URI or well-known web miner"
    severity = "review"
  strings:
    $stratum = "stratum+tcp://" ascii nocase
    $stratum_ssl = "stratum+ssl://" ascii nocase
    $coinhive = "CoinHive.Anonymous" ascii
  condition:
    any of them
}
