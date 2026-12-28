# Checks the links of Markdown documents, from the root of the repository.
#
#   perl scripts/tests/links.pl <document>...        one line for each link whose file or heading is missing
#   perl scripts/tests/links.pl --list <document>    the target of every link
#   perl scripts/tests/links.pl --slug <heading>     the anchor that GitHub gives a heading
use strict;
use warnings;
use open qw(:std :encoding(UTF-8));
use Encode qw(decode);

my $here = "https://github.com/r5n-labs/clis/blob/develop/";
@ARGV = map { decode("UTF-8", $_) } @ARGV;

# The lines of a document, with every line of a code block empty.
sub prose {
    open(my $file, "<", $_[0]) or die "$_[0]: $!\n";
    my $fenced = 0;
    return map { chomp; if (/^\s*(?:```|~~~)/) { $fenced = !$fenced; "" } else { $fenced ? "" : $_ } } <$file>;
}

sub slug {
    my ($heading) = @_;
    $heading =~ s/\[([^\]]*)\]\([^)]*\)/$1/g;
    $heading = lc $heading;
    $heading =~ s/[^\p{L}\p{M}\p{N}\p{Pc} -]//g;
    return $heading =~ s/ /-/gr;
}

my %anchors;
sub anchors {
    my ($path) = @_;
    return $anchors{$path} //= do {
        my (%seen, %found);
        for (prose($path)) {
            next unless /^#{1,6}\s+(.*?)\s*#*\s*$/;
            my $slug = slug($1);
            my $count = $seen{$slug}++;
            $found{ $count ? "$slug-$count" : $slug } = 1;
        }
        \%found;
    };
}

sub links {
    my ($line, @links) = (0);
    for my $text (prose($_[0])) {
        $line++;
        $text =~ s/`[^`]*`//g;
        push @links, [$line, $1] while $text =~ /\[(?:[^\]\[]|\[[^\]]*\])*\]\(([^)\s]+)\)/g;
    }
    return @links;
}

sub normal {
    my @parts;
    for (split m{/}, $_[0]) {
        next if $_ eq "" || $_ eq ".";
        if ($_ eq "..") { pop @parts } else { push @parts, $_ }
    }
    return join "/", @parts;
}

if (@ARGV == 2 && $ARGV[0] eq "--slug") { print slug($ARGV[1]), "\n"; exit }
if (@ARGV == 2 && $ARGV[0] eq "--list") { print "$_->[1]\n" for links($ARGV[1]); exit }

for my $document (@ARGV) {
    my $directory = $document =~ m{^(.*)/} ? $1 : "";
    for (links($document)) {
        my ($line, $target) = @$_;
        my ($path, $anchor) = split /#/, $target =~ s/^\Q$here\E//r, 2;
        next if $path =~ /^[a-z][a-z0-9+.-]*:/i;
        my $file = $target =~ /^\Q$here\E/ ? normal($path) : $path eq "" ? $document : normal("$directory/$path");
        if (!-e $file) { print "$document:$line $target: $file does not exist\n" }
        elsif (defined $anchor && $file =~ /\.md$/ && !anchors($file)->{$anchor}) { print "$document:$line $target: no heading #$anchor in $file\n" }
    }
}
