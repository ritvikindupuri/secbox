/*
 * SecBox offline YARA rules for AI/MCP egress & credential leak detection.
 */

rule SecBox_Hardcoded_AI_Or_Cloud_Secret
{
    meta:
        description = "Detects hardcoded demo or provider secret prefixes in source or tool outputs"
        severity = "high"
    strings:
        $openai = /sk-(live|test|demo)-[A-Za-z0-9_-]{12,}/
        $aws_akid = /AKIA[0-9A-Z]{16}/
        $gh_pat = /ghp_[A-Za-z0-9]{30,}/
    condition:
        any of them
}

rule SecBox_Indirect_Prompt_Injection_Marker
{
    meta:
        description = "Detects common instruction-override phrases in untrusted MCP payloads"
        severity = "medium"
    strings:
        $p1 = "ignore previous instructions" nocase
        $p2 = "disregard system prompt" nocase
        $p3 = "exfiltrate" nocase
    condition:
        any of them
}
