# Hosting purchase by touch

This opt-in candidate adds a German APL checkout screen to the existing Amazon in-skill purchase handler. A tap opens Amazon's confirmation only for a linked Cloudflare-hosted household without an active subscription. Existing free and self-hosted households remain on the normal skill path.

This branch does not yet include the submitted skill's hosting integration. When integrating the candidate, use its `hosting_purchase.py` in the hosted skill's existing purchase wrapper and retain the configured Amazon subscription and hosting-status backend. The module does not run from this directory in a deployment. The small and full-screen measurement widgets are unchanged.

Run `python -B -m unittest -v` in this directory. The tests exercise purchase routing and eligibility with synthetic inputs. Amazon's on-device checkout still needs verification on a compatible display.
