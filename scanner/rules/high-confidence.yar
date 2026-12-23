rule EICAR_Standard_Antivirus_Test_File {
  meta:
    description = "Standard EICAR antivirus test string for scanner self-verification"
    license = "Public Domain"
    severity = "high"
  strings:
    $eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
  condition:
    $eicar
}
