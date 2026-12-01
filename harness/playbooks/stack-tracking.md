# Playbook: Martech, Pixels & GTM Forensics

1. Distinguish tags loaded directly in homepage HTML (`html`) vs tags injected dynamically via `googletagmanager.com/gtm.js` (`gtm`).
2. Group tools by intent: `ads` (retargeting/paid acquisition), `attribution` (mobile MMP), `testing` (CRO maturity), `abm_sales` (de-anonymizing enterprise visitors), `lifecycle` (CRM/messaging), and `affiliate` (partner-led growth).
3. Cross-reference DNS SPF/MX records (`dns_infra`) against frontend scripts to uncover server-side email providers (`Customer.io`, `HubSpot`, `Klaviyo`, `Resend`, `SendGrid`).
4. Never equate installed ad pixels with active ad spend—state "installed, tracking intent" unless ad library entries confirm live campaigns.
