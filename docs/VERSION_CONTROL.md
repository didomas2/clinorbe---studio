# Clinorbe — Official Version Control and Development Governance Protocol

## 1. Document Identification

| Field | Value |
|---|---|
| Document ID | HT-ET02C-PRO-001 |
| Document Version | 1.0 |
| Effective Date | 2026-12-07 |
| Project | Clinorbe |
| Former Project Name | HealthTech |
| Reference Application Version | 0.12.29 |
| Reference Data Schema Version | 2.16.0 |
| Repository | didomas2/clinorbe---studio |
| Repository Visibility | Private |
| Primary Branch | main |
| Development Environment | Google AI Studio |
| Classification | Internal and Confidential |
| Governance Authority | Project Founder |

## 2. Purpose

This document establishes the official version control, source code governance, development workflow, security requirements, release management, and recovery procedures for Clinorbe.

Clinorbe is a proprietary modular SaaS platform designed for integrated healthcare practice and clinic management.

All developers, collaborators, artificial intelligence development tools, and technical service providers must comply with this protocol when working on the project.

## 3. Official Source Code Repository

The official source code repository is:

https://github.com/didomas2/clinorbe---studio

The repository must remain private unless explicitly authorized otherwise by the project founder.

The repository is the official reference for approved and version-controlled source code.

Google AI Studio is currently the primary development environment.

Local source code backups must be maintained independently of both platforms.

The founder must retain administrative control over the repository and associated services.

## 4. Initial Official Baseline

The initial official source code baseline was established on December 6, 2026.

- Application version: 0.12.29
- Data schema version: 2.16.0
- Official tag: v0.12.29
- Reference commit: aad38deb111d367d5da901e399ae8490d2f39233
- Release title: Clinorbe v0.12.29 — Initial Official Baseline
- Classification: Internal Development Pre-release
- Source files: 400
- Database migrations: 22
- Source code transfer integrity: 100%

The official baseline must be preserved.

It must not be deleted, overwritten, or reassigned without explicit authorization from the founder.

## 5. Branching Strategy

### 5.1 Current Development Strategy

During the initial prototyping phase, Clinorbe uses the main branch as its primary development and integration branch.

This simplified strategy is required by the currently available Google AI Studio integration workflow.

Only reviewed and approved development packages should be committed to the main branch.

The main branch must not be interpreted as a production-ready environment.

Validated development milestones must be identified through Git tags and GitHub releases.

### 5.2 Future Branching Strategy

When technically appropriate, the following branches may be introduced:

- main: Stable and approved reference versions.
- develop: Development and integration.
- feature/*: New features.
- fix/*: Bug fixes.
- hotfix/*: Urgent corrections.
- release/*: Release preparation, when necessary.

Additional branches must not be introduced without evaluating compatibility with Google AI Studio and the overall development workflow.

The introduction of paid branch protection features requires prior financial authorization.

## 6. Commit Message Standard

Commit messages should follow the Conventional Commits 1.0.0 specification.

The preferred language for commit messages is English.

Standard format:

type(scope): description

Supported commit types:

- feat: New functionality.
- fix: Bug correction.
- docs: Documentation changes.
- refactor: Internal code restructuring.
- perf: Performance improvements.
- style: Code formatting without behavioral changes.
- test: Automated test changes.
- chore: Maintenance and organizational changes.
- build: Build system or dependency changes.
- ci: Continuous integration changes.
- revert: Reversal of previous changes.

Examples:

- feat(crm): add lead tracking
- fix(agenda): prevent duplicate appointments
- docs: establish version control governance
- refactor(patients): simplify registration logic
- perf(dashboard): optimize data queries
- test(finance): add billing validation tests
- chore(security): strengthen repository exclusions

Automatically generated commit messages may be accepted when they accurately describe the implemented changes.

Commit messages must not include credentials, patient information, confidential identifiers, or unauthorized references to third-party systems.

## 7. Application Versioning

Clinorbe follows a versioning policy based on Semantic Versioning 2.0.0, adapted to its current pre-production development phase.

Version format:

MAJOR.MINOR.PATCH

### MAJOR

Reserved for significant compatibility or product generation changes.

Version 1.0.0 requires formal approval of functional, commercial, infrastructure, security, and operational readiness.

### MINOR

Used for relevant new functionalities, significant compatible improvements, and substantial new modules.

Example:

0.12.29 to 0.13.0

### PATCH

Used for bug fixes and minor compatible improvements.

Example:

0.12.29 to 0.12.30

### Documentation and Maintenance

Documentation-only changes and non-functional organizational improvements do not necessarily require an application version increment.

Application version changes must remain consistent across all relevant configuration files and version declarations.

Previously published tags must never be reused for different source code contents.

## 8. Database Schema Versioning

The database schema version must remain independent of the application version.

The database schema version should only change when modifications affect database structure, data compatibility, or migration requirements.

Existing migrations must be preserved.

Previously applied migrations must not be modified indiscriminately.

Corrections to migrations already applied in shared environments should preferably be introduced through new migration files.

Database changes must be reviewed for:

- Data integrity.
- Backward compatibility.
- Migration safety.
- Data loss risks.
- Rollback feasibility.
- Security and privacy implications.
- Multi-tenant isolation.

## 9. Official Development Workflow

Every development package must follow this workflow:

1. Define the functional and technical requirements.
2. Assign a development package identifier.
3. Prepare the implementation prompt or technical specification.
4. Implement the approved requirements.
5. Execute functional validation.
6. Verify existing functionalities for regressions.
7. Export the updated source code.
8. Perform a comparative source code review.
9. Review security, privacy, and intellectual property risks.
10. Update the changelog when applicable.
11. Obtain approval for the development package.
12. Commit and push the approved changes to GitHub.
13. Confirm synchronization status.
14. Create a tag and release when appropriate.
15. Preserve the corresponding local backup.

Implementation must not proceed beyond the approved scope without authorization.

Artificial intelligence development tools must report the changes performed, validation results, limitations, pending issues, and the suggested commit message.

## 10. Google AI Studio Integration

Google AI Studio is currently connected to the official GitHub repository.

The integration must be used carefully to prevent accidental overwriting, synchronization conflicts, or unauthorized publication.

Before pushing changes:

- Review the modified files.
- Verify that no confidential information is included.
- Confirm that the intended repository and branch are correct.
- Review the commit message.
- Preserve a local backup when applicable.

Before pulling external changes:

- Preserve any unsynchronized local work.
- Review the remote changes.
- Verify that no unexpected modifications exist.
- Resolve potential conflicts before continuing development.

The Google AI Studio project must not be disconnected from the official repository without prior evaluation.

Bidirectional synchronization must be independently validated before simultaneous multi-developer work is introduced.

## 11. Tags and Releases

Git tags identify specific source code revisions.

GitHub releases document relevant development milestones and provide source code recovery references.

Tag naming format:

vMAJOR.MINOR.PATCH

Example:

v0.12.29

A release should be created for:

- Major development milestones.
- Completion of relevant modules.
- Significant architectural changes.
- Important security improvements.
- Strategic validation milestones.
- Approved product versions.

During the prototyping phase, releases must be classified as pre-releases.

Each release should include:

- Application version.
- Database schema version.
- Reference commit.
- Summary of changes.
- Validation results.
- Known limitations.
- Pending technical issues.
- Security and usage restrictions.

Creating a GitHub release does not authorize application deployment or production use.

## 12. Changelog Management

The CHANGELOG.md file must preserve the historical development record.

Relevant modifications should be documented under appropriate release or Unreleased sections.

Historical entries must not be removed or rewritten without justification.

Changelog entries should include, when applicable:

- Development package identifiers.
- New functionalities.
- Improvements.
- Bug fixes.
- Security changes.
- Database changes.
- Compatibility changes.
- Validation limitations.

## 13. Backup Management

Local backups must be maintained independently of GitHub and Google AI Studio.

Recommended filename conventions:

- clinorbe-v0.12.29-dev.zip
- clinorbe-v0.12.29-validated.zip
- clinorbe-v0.12.29-github.zip
- clinorbe-v0.12.29-release.zip
- clinorbe-backup-2026-12-07.zip

When multiple backups share the same application version, a date, development package identifier, or commit hash should be included to prevent ambiguity.

Strategic backups must be protected against unauthorized access.

Important releases should have their source code recovery integrity verified.

SHA-256 checksums may be recorded to verify the integrity of specific backup files.

## 14. Security and Confidentiality

The following rules are mandatory:

- Keep the official repository private.
- Maintain two-factor authentication.
- Protect account recovery credentials.
- Never share personal account passwords.
- Never commit real API keys.
- Never commit access tokens.
- Never commit private keys.
- Never commit production credentials.
- Never commit confidential environment files.
- Never commit real clinical data during prototyping.
- Never commit unauthorized personal information.
- Never expose internal development prompts through public application directories.
- Never introduce unauthorized third-party proprietary materials.
- Never add an open-source license without explicit authorization.
- Never perform force pushes without technical evaluation.
- Never delete official tags or releases without authorization.
- Never deploy the application publicly without security approval.

The .gitignore file must be maintained and reviewed regularly.

Repository exclusion rules are not a substitute for source code security reviews.

Files excluded from Git may still be exposed by application build or deployment processes.

## 15. Intellectual Property Protection

Clinorbe is proprietary and confidential software.

All rights reserved.

Unauthorized disclosure, distribution, reproduction, or commercial use of proprietary Clinorbe materials is prohibited.

Third-party dependencies remain subject to their respective licenses.

No open-source license is granted for the proprietary Clinorbe codebase by this document.

Internal source code and documentation must not contain unauthorized references, trademarks, proprietary materials, or confidential identifiers belonging to competing software providers or institutional systems.

Internal strategic prompts must be maintained separately from publicly accessible application resources.

Dependency license compliance must be reviewed before commercial distribution.

## 16. Healthcare Data Protection

Clinorbe development must consider:

- Privacy by Design.
- Privacy by Default.
- Security by Design.
- Data minimization.
- Principle of least privilege.
- Tenant isolation.
- Environment segregation.
- Brazilian General Data Protection Law (LGPD).
- Applicable healthcare information security requirements.
- Applicable SBIS requirements.

Only fictional patient data may be used during the current prototyping phase.

Real patient data processing requires prior technical, legal, operational, and security approval.

This protocol does not constitute regulatory certification or authorization for clinical use.

## 17. Collaboration Governance

Future developers must receive individual access permissions.

Shared accounts are prohibited.

Access privileges must follow the principle of least privilege.

The founder must retain administrative control.

External collaborators must comply with applicable confidentiality and intellectual property agreements.

Repository access must be reviewed periodically and revoked when no longer required.

Simultaneous modifications to the same application areas should be coordinated to prevent synchronization conflicts.

## 18. Infrastructure and Deployment Governance

Infrastructure services must not be provisioned without authorization.

Free and economically sustainable solutions should be prioritized during prototyping.

No paid service subscriptions may be initiated without approval from the founder.

Future infrastructure must consider separate environments for:

- Development.
- Staging and validation.
- Production.

Application deployment must be preceded by appropriate security, privacy, performance, backup, and recovery validation.

Repository synchronization and release creation do not constitute production deployment.

## 19. Incident and Recovery Procedures

If an implementation introduces unexpected failures:

1. Suspend further commits.
2. Preserve the current source code.
3. Identify the affected changes.
4. Compare against the latest validated version.
5. Correct or revert the changes.
6. Execute validation tests.
7. Document the incident.

If synchronization fails:

1. Preserve a local backup.
2. Review local and remote differences.
3. Avoid destructive recovery actions.
4. Resolve conflicts through controlled procedures.

If credentials are exposed:

1. Revoke or rotate the affected credentials immediately.
2. Assess the extent of exposure.
3. Review repository history.
4. Apply corrective security measures.
5. Document the incident.

If source code recovery is required:

1. Identify the validated commit or tag.
2. Download or restore the corresponding source code.
3. Verify file integrity.
4. Reconstruct the application in an isolated environment.
5. Validate application behavior before replacing any existing environment.

Recovering source code does not automatically guarantee recovery of databases, configuration secrets, or operational infrastructure.

## 20. Current Project Limitations

As of the establishment of this protocol:

- The application remains under development.
- Production deployment is not authorized.
- Real patient data processing is not authorized.
- Full independent security validation remains pending.
- Dependency license auditing remains pending.
- Independent application reconstruction testing remains pending.
- Production infrastructure has not been provisioned.
- Complete environment segregation remains pending.
- Reverse GitHub-to-Google-AI-Studio synchronization validation remains pending.

These limitations must not be represented as completed activities without documented evidence.

## 21. Protocol Maintenance

This document must be reviewed whenever significant changes occur in:

- Software architecture.
- Development tooling.
- Version control workflows.
- Infrastructure.
- Security requirements.
- Regulatory requirements.
- Collaboration arrangements.
- Product maturity.

Changes to this protocol require founder approval and must be recorded through version control.

This document is subordinate to the Clinorbe Master Plan and project governance directives.

## 22. Document Revision History

| Version | Date | Description |
|---|---|---|
| 1.0 | 2026-12-07 | Initial version control and development governance protocol |

---

Clinorbe — Internal and Confidential.

Proprietary software. All rights reserved.
