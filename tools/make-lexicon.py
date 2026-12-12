"""Regenerates lexicon.js (word lists for the Schrijven decoder) from the open `wordfreq` data (CC BY-SA 4.0).
   pip install wordfreq && python3 tools/make-lexicon.py"""
import re, json
from wordfreq import top_n_list, zipf_frequency
ok = re.compile(r"^[a-zàáâäçèéêëìíîïñòóôöùúûüÿ]{2,22}$")
out = {}
for l, minz, cap in (('nl', 2.6, 45000), ('en', 3.2, 9000), ('es', 3.4, 6000)):
    out[l] = ' '.join([w for w in top_n_list(l, 200000) if ok.match(w) and zipf_frequency(w, l) >= minz][:cap])
open('lexicon.js', 'w').write('/* Word lists derived from the open "wordfreq" data (CC BY-SA 4.0), ordered by frequency. */\nself.ELLES_LEX=' + json.dumps(out, ensure_ascii=False) + ';\n')
