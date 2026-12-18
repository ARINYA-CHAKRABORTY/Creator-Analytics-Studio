from docx import Document
from pathlib import Path
from copy import deepcopy
folder=Path(__file__).parent
d=Document(folder/'reference.docx')
p=d.paragraphs
def put(x,text):
    x.runs[0].text=text
    for r in x.runs[1:]: r.text=''
changes={
2:'Multi-Platform Creator Analytics and Trend-Based Content Recommendation System',
3:'Version 1.1',
18:'Version 1.1   |   17 December 2026   |   Arinya Chakraborty   |   First release',
27:'One creator can use labelled demo data or connect real accounts. The creator sets the success metric, reviews ranked ideas and records results after publishing on the platform.',
29:'Project 1 template, README setup guide, YouTube Data and Analytics API references, and Meta’s Instagram Platform insights guide.',
33:'A local web app for one creator. Demo and real workspaces keep separate profiles, goals, histories, trends and experiments.',
35:'Review goals, compare posts, collect trend references and test ranked briefs.',
39:'React and Vite run the interface. Node.js and Express serve the TypeScript app. PostgreSQL stores the data, with PGlite for local use.',
41:'Instagram requires a professional account. Provider permissions and API coverage limit the metrics available.',
43:'The README covers startup, provider registration, verification and testing.',
45:'Ranking uses local rules and templates. Only live imports need provider credentials.',
48:'Dashboard, Goals, Recommendations, Experiments, Trend library, Creator profile and Connections.',
52:'Google OAuth, YouTube Data and Analytics APIs, Meta OAuth and Instagram API.',
54:'Use HTTPS for providers and the Meta callback. Local testing can use HTTP on loopback.',
57:'4.1 Accounts and analytics',
58:'High priority. The creator chooses demo data or real accounts.',
59:'FR-01 — Connect with read permissions, sync on demand and show status, last sync, errors and empty results. Disconnect removes local tokens and imported posts.',
60:'FR-02 — Group posts by platform and publication date. Let the creator correct topic and format tags and compare formats over equal periods. Show the sample size.',
61:'For discovery, prefer Instagram non-follower reach. For YouTube growth, show subscribers gained and gains per 1,000 views. Mark missing values unavailable.',
62:'4.2 Goals and recommendations',
63:'High priority. The creator defines success before the system ranks ideas.',
64:'FR-03 — Save niche, audience, language, region, formats and weekly capacity. Offer discovery, growth, watch time and saves or shares as presets.',
65:'FR-04 — Keep the original goal text. Let the creator review and edit platform, goal, audience, format, faceless constraint, capacity, target amount and deadline.',
66:'FR-05 — Exclude incompatible ideas before scoring. Return up to three varied briefs with title, platform, format, hook, outline, rationale, evidence and tracking metric.',
70:'Keep the last successful import visible while the server requests updated metrics.',
72:'Label fallback metrics. Mark ideas with fewer than three usable posts of the same topic, format and platform as exploratory.',
74:'Keep encrypted tokens on the server. Check OAuth state before exchanging codes. Restrict the single-creator service to a trusted local environment.',
76:'Support desktop and mobile browsers. Identical inputs and scoring dates must give identical rankings without an AI service.',
78:'Weight performance at 40%, goal fit at 25%, trends at 20% and feasibility at 15%. Rescale available metrics when data is missing.',
80:'Compare against creator medians with a 60-day half-life and three neutral observations. Use discounted topic or format evidence for sparse groups.',
82:'Lift compares performance with the creator’s median. A Trial Reel tests content with non-followers.',
84:'Profile → editable goal → post and trend evidence → ranked briefs → experiment → manual result.',
86:'Verify live account access and metric coverage during provider testing. Automated Instagram audio discovery and publishing remain outside this release.'}
for i,v in changes.items():put(p[i],v)
for i,v in [(57,'4.3 Trend library and experiments'),(59,'FR-06 — Save linked trends by topic, platform, region and date. Import regional YouTube popularity signals. Cite matching creator-saved Instagram audio with its date.'),(59,'FR-07 — Save a brief, choose a Trial Reel, Reel, Short, carousel or long video, and record the published URL and outcome manually.')]:
    q=deepcopy(p[i]._p)
    p[67]._p.addprevious(q)
    from docx.text.paragraph import Paragraph
    put(Paragraph(q,p[i]._parent),v)
d.core_properties.title=changes[2]
d.save(folder/'SRS_project1_25BAI1180.docx')
