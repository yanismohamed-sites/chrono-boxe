.PHONY: check
check:
	test -d public && ! test -L public
	test -s public/index.html
	grep -Eiq '<title[^>]*>[^<[:space:]]' public/index.html
	grep -Eiq '<h1([[:space:]]|>)' public/index.html
	! find public -type l -print | grep -q .
