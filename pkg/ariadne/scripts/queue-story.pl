# Takes out of a story of `queue-story.sh` whatever differs from run to run: times, numbers of processes,
# durations, the name of the machine, the place of the home. Runs and hashes get numbers in the order in which
# they appear, so that two places which name the same one still do.
use strict;
use warnings;
my ($home, $host) = @ARGV;
my %known;
my %count;
sub named {
    my ($kind, $text) = @_;
    return $known{"$kind $text"} //= "<$kind " . ++$count{$kind} . ">";
}
local $/;
my $text = <STDIN>;
$text =~ s/\Q$home\E/<home>/g;
$text =~ s/\Q$host\E/<host>/g if length $host;
$text =~ s/\b(\d{8}T\d{9}Z)\b/named("run", $1)/ge;
$text =~ s/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z/<time>/g;
$text =~ s/\b([0-9a-f]{64}|[0-9a-f]{40})\b/named("hash", $1)/ge;
# A short form of a hash gets the number of the hash that it stands for.
$text =~ s/\b([0-9a-f]{12}|[0-9a-f]{7})\b/my $short = $1; my ($full) = grep { m{^hash \Q$short\E} } sort keys %known; $full ? "<" . length($short) . " of " . substr($known{$full}, 1) : $short/ge;
$text =~ s/(is not valid JSON \()(?:[^()\n]|\([^()\n]*\))*\)/$1<cause>)/g;
$text =~ s/(cannot be read \()(?:JSON Parse error: |Unexpected end of JSON)(?:[^()\n]|\([^()\n]*\))*\)/$1JSON Parse error: <words>)/g;
$text =~ s/("durationMs":\s*)\d+/${1}0/g;
# The digest of a part of the journal, which holds times.
$text =~ s/("foldedDigest":\s*)\d+/${1}0/g;
$text =~ s{\b\d+m \d+s of agent time}{<duration> of agent time}g;
$text =~ s/("p(?:g)?id":\s*|\bpid |\bagent group |\bpgrep -l -g )(\d+)/$1 . named("process", $2)/ge;
$text =~ s/("start":\s*)"[^"]*"/$1<start>/g;
$text =~ s/("processSpace":\s*)(?:null|"[^"]*")/$1<space>/g;
# What git says differs between its versions.
$text =~ s/\bfatal: Unable to create '.*?(?=; [A-Z]|",?$)/fatal: <words of git>/gm;
$text =~ s/\bfatal: (?:\(null\)|[^;()"\n])+/fatal: <words of git>/g;
$text =~ s/(git cannot hash the working tree: ).*?(; Commit, remove or ignore)/$1<words of git>$2/g;
$text =~ s/^    "hint": null,\n//gm;
$text =~ s/\bari-base-\w{6}\b/ari-base-<random>/g;
$text =~ s/\.(ari-|\d+\.)[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.tmp\b/"." . ($1 eq "ari-" ? $1 : "") . "<random>.tmp"/ge;
# clikit words an error on the error output without the frame of cli-core.
$text =~ s/^! \x{e2}\x{94}\x{82}\n//gm;
$text =~ s/^! \x{e2}\x{96}[\x{b2}\x{a0}]  /! error: /gm;
$text =~ s/^! \x{e2}\x{97}\x{8f}  (?!caused by: )/! hint: /gm;
$text =~ s/^! \x{e2}\x{97}\x{8f}  /! /gm;
print $text;
