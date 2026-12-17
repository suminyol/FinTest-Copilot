#!/usr/bin/env python3
"""Builds postman/FinTest_Loan_API_Collection.json.

The collection is generated so its test scripts stay consistent and reviewable
in one place. Run: python3 postman/build-collection.py
"""
import json
import pathlib
import uuid

NS = uuid.UUID("6f1d2c1e-6a0b-4b6e-9a51-6a1f2f0c0a11")
HERE = pathlib.Path(__file__).parent


def req(name, method, path, *, body=None, auth="applicantToken", headers=None, tests=(), pre=()):
    hdr = [{"key": "Content-Type", "value": "application/json"}] if body is not None else []
    if auth:
        hdr.append({"key": "Authorization", "value": "Bearer {{" + auth + "}}"})
    for k, v in (headers or {}).items():
        hdr.append({"key": k, "value": v})
    item = {
        "id": str(uuid.uuid5(NS, name)),
        "name": name,
        "request": {
            "method": method,
            "header": hdr,
            "url": {
                "raw": "{{baseUrl}}" + path,
                "host": ["{{baseUrl}}"],
                "path": [p for p in path.split("?")[0].split("/") if p],
            },
        },
        "event": [],
    }
    if body is not None:
        item["request"]["body"] = {
            "mode": "raw",
            "raw": body if isinstance(body, str) else json.dumps(body, indent=2),
            "options": {"raw": {"language": "json"}},
        }
    if pre:
        item["event"].append({"listen": "prerequest", "script": {"type": "text/javascript", "exec": list(pre)}})
    if tests:
        item["event"].append({"listen": "test", "script": {"type": "text/javascript", "exec": list(tests)}})
    return item


def folder(name, items, description=""):
    return {"name": name, "description": description, "item": items}


def status(code):
    return f"pm.test('status is {code}', () => pm.response.to.have.status({code}));"


def error(code, http):
    return [
        status(http),
        f"pm.test('error code is {code}', () => {{",
        "  const e = pm.response.json().error;",
        f"  pm.expect(e.code).to.eql('{code}');",
        "  pm.expect(e.message).to.be.a('string');",
        "  pm.expect(e.requestId).to.be.a('string');",
        "});",
    ]


def validation_on(field):
    return error("VALIDATION_ERROR", 400) + [
        f"pm.test('validation error points at {field}', () => {{",
        "  const paths = pm.response.json().error.details.map((d) => d.path);",
        f"  pm.expect(paths).to.include('{field}');",
        "});",
    ]


APPLICATION = {
    "fullName": "Kavya Iyer",
    "dateOfBirth": "1990-05-10",
    "phone": "{{applicantPhone}}",
    "addressLine": "14 Test Lane, Koramangala",
    "city": "Bengaluru",
    "state": "Karnataka",
    "pincode": "560034",
    "employmentType": "SALARIED",
    "employerName": "Fictional Systems Pvt Ltd",
    "monthlyIncome": 80000,
    "existingMonthlyEmi": 5000,
    "creditScore": 760,
    "loanPurpose": "PERSONAL",
    "loanAmount": 120000,
    "tenureMonths": 12,
}


def application(**overrides):
    return {**APPLICATION, **overrides}


ELIG = {k: APPLICATION[k] for k in ("dateOfBirth", "monthlyIncome", "existingMonthlyEmi", "creditScore", "loanAmount", "tenureMonths")}

NEW_USER = [
    "// Fictional applicant, unique per run. Nothing here is a real credential.",
    "const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);",
    "pm.collectionVariables.set('{v}Email', `newman.${{id}}@postman.fintest.test`);",
    "pm.collectionVariables.set('{v}Password', `Pm${{id}}9x`);",
    "pm.collectionVariables.set('applicantPhone', '9' + String(Math.floor(100000000 + Math.random() * 899999999)));",
]

items = [
    folder("01 Health", [
        req("Health check", "GET", "/health", auth=None, tests=[
            status(200),
            "pm.test('service reports ok', () => pm.expect(pm.response.json().status).to.eql('ok'));",
        ]),
    ]),
    folder("02 Authentication", [
        req("Register applicant", "POST", "/api/los/auth/register", auth=None,
            body='{\n  "fullName": "Kavya Iyer",\n  "email": "{{applicantEmail}}",\n  "password": "{{applicantPassword}}"\n}',
            pre=[l.format(v="applicant") for l in NEW_USER],
            tests=[
                status(201),
                "const reg = pm.response.json().data;",
                "pm.test('applicant role and token returned', () => {",
                "  pm.expect(reg.user.role).to.eql('APPLICANT');",
                "  pm.expect(reg.token).to.be.a('string');",
                "});",
                "pm.test('password hash is never returned', () => pm.expect(reg.user).to.not.have.property('passwordHash'));",
                "pm.collectionVariables.set('applicantToken', reg.token);",
            ]),
        req("Login applicant", "POST", "/api/los/auth/login", auth=None,
            body='{\n  "email": "{{applicantEmail}}",\n  "password": "{{applicantPassword}}"\n}',
            tests=[
                status(200),
                "pm.test('token and expiry returned', () => {",
                "  const d = pm.response.json().data;",
                "  pm.expect(d.token).to.be.a('string');",
                "  pm.expect(Date.parse(d.expiresAt)).to.be.above(Date.now());",
                "  pm.collectionVariables.set('applicantToken', d.token);",
                "});",
            ]),
        req("Login with wrong password", "POST", "/api/los/auth/login", auth=None,
            body='{\n  "email": "{{applicantEmail}}",\n  "password": "{{applicantPassword}}-wrong"\n}',
            tests=error("INVALID_CREDENTIALS", 401) + [
                "pm.test('generic message does not reveal which field was wrong', () =>",
                "  pm.expect(pm.response.json().error.message).to.eql('Email or password is incorrect'));",
            ]),
        req("Login with missing fields", "POST", "/api/los/auth/login", auth=None,
            body={"email": "", "password": ""}, tests=error("VALIDATION_ERROR", 400)),
        req("Current user", "GET", "/api/los/auth/me", tests=[
            status(200),
            "pm.test('returns the signed-in applicant', () =>",
            "  pm.expect(pm.response.json().data.email).to.eql(pm.collectionVariables.get('applicantEmail')));",
        ]),
        req("Login admin", "POST", "/api/los/auth/login", auth=None,
            body='{\n  "email": "{{adminEmail}}",\n  "password": "{{adminPassword}}"\n}',
            pre=[
                "// adminPassword is never stored in the exported files: pass it at run time,",
                "// e.g. newman ... --env-var adminPassword=$SEED_USER_PASSWORD",
                "if (!pm.environment.get('adminPassword') && !pm.variables.get('adminPassword')) {",
                "  throw new Error('adminPassword is not set. Provide it with --env-var or in your local environment.');",
                "}",
            ],
            tests=[
                status(200),
                "const d = pm.response.json().data;",
                "pm.test('user is an admin', () => pm.expect(d.user.role).to.eql('ADMIN'));",
                "pm.collectionVariables.set('adminToken', d.token);",
            ]),
    ]),
    folder("03 Eligibility and applications", [
        req("Eligibility preview - eligible", "POST", "/api/los/eligibility/check", body=ELIG, tests=[
            status(200),
            "const d = pm.response.json().data;",
            "pm.test('applicant is eligible', () => pm.expect(d.status).to.eql('ELIGIBLE'));",
            "pm.test('EMI and rate are positive', () => {",
            "  pm.expect(d.emiAmount).to.be.above(0);",
            "  pm.expect(d.annualInterestRate).to.be.above(0);",
            "});",
            "pm.test('every rule check passed', () => d.checks.forEach((c) => pm.expect(c.passed, c.rule).to.be.true));",
        ]),
        req("Eligibility preview - credit score 649", "POST", "/api/los/eligibility/check",
            body={**ELIG, "creditScore": 649}, tests=[
                status(200),
                "const d = pm.response.json().data;",
                "pm.test('649 is below the 650 minimum: not eligible', () => pm.expect(d.status).to.eql('NOT_ELIGIBLE'));",
                "pm.test('the credit score rule is the one that fails', () =>",
                "  pm.expect(d.checks.find((c) => c.rule === 'CREDIT_SCORE').passed).to.be.false);",
            ]),
        req("Eligibility preview - credit score 650", "POST", "/api/los/eligibility/check",
            body={**ELIG, "creditScore": 650}, tests=[
                status(200),
                "pm.test('650 meets the minimum', () =>",
                "  pm.expect(pm.response.json().data.checks.find((c) => c.rule === 'CREDIT_SCORE').passed).to.be.true);",
            ]),
        req("Reject loan amount below minimum", "POST", "/api/los/applications",
            body=application(loanAmount=9999), tests=validation_on("loanAmount")),
        req("Reject loan amount above maximum", "POST", "/api/los/applications",
            body=application(loanAmount=1000001), tests=validation_on("loanAmount")),
        req("Reject tenure above maximum", "POST", "/api/los/applications",
            body=application(tenureMonths=61), tests=validation_on("tenureMonths")),
        req("Reject tenure below minimum", "POST", "/api/los/applications",
            body=application(tenureMonths=5), tests=validation_on("tenureMonths")),
        req("Reject blank mandatory field", "POST", "/api/los/applications",
            body=application(fullName="   "), tests=validation_on("fullName")),
        req("Submit valid application", "POST", "/api/los/applications", body=application(), tests=[
            status(201),
            "const d = pm.response.json().data;",
            "pm.test('application is submitted', () => {",
            "  pm.expect(d.status).to.eql('SUBMITTED');",
            "  pm.expect(d.referenceNo).to.match(/^LN-\\d+$/);",
            "  pm.expect(d.loan.amount).to.eql(120000);",
            "  pm.expect(d.loan.tenureMonths).to.eql(12);",
            "});",
            "pm.collectionVariables.set('applicationId', d.id);",
        ]),
        req("Reject second pending application", "POST", "/api/los/applications",
            body=application(), tests=error("PENDING_APPLICATION_EXISTS", 409)),
        req("Get own application", "GET", "/api/los/applications/{{applicationId}}", tests=[
            status(200),
            "pm.test('returns the submitted application', () =>",
            "  pm.expect(pm.response.json().data.id).to.eql(pm.collectionVariables.get('applicationId')));",
        ]),
        req("List own applications", "GET", "/api/los/applications", tests=[
            status(200),
            "pm.test('only the applicant\\'s single application is listed', () => {",
            "  const list = pm.response.json().data;",
            "  pm.expect(list).to.have.lengthOf(1);",
            "  pm.expect(list[0].id).to.eql(pm.collectionVariables.get('applicationId'));",
            "});",
        ]),
    ]),
    folder("04 Authorization", [
        req("Register second applicant", "POST", "/api/los/auth/register", auth=None,
            body='{\n  "fullName": "Curious Applicant",\n  "email": "{{intruderEmail}}",\n  "password": "{{intruderPassword}}"\n}',
            pre=[l.format(v="intruder") for l in NEW_USER],
            tests=[status(201), "pm.collectionVariables.set('intruderToken', pm.response.json().data.token);"]),
        req("Other applicant cannot read the application", "GET", "/api/los/applications/{{applicationId}}",
            auth="intruderToken", tests=error("APPLICATION_NOT_FOUND", 404) + [
                "pm.test('no application data leaks', () => pm.expect(pm.response.json()).to.not.have.property('data'));",
            ]),
        req("Other applicant cannot read the repayments", "GET", "/api/los/applications/{{applicationId}}/repayments",
            auth="intruderToken", tests=error("APPLICATION_NOT_FOUND", 404)),
        req("Applicant cannot approve", "POST", "/api/los/admin/applications/{{applicationId}}/approve",
            body={}, tests=error("FORBIDDEN", 403)),
        req("Missing token is rejected", "GET", "/api/los/applications", auth=None, tests=error("AUTH_REQUIRED", 401)),
        req("Tampered token is rejected", "GET", "/api/los/applications", auth=None,
            headers={"Authorization": "Bearer {{applicantToken}}x"}, tests=error("AUTH_INVALID", 401)),
        req("Applicant cannot use the QA platform API", "GET", "/api/qa/test-cases", tests=error("FORBIDDEN", 403)),
    ]),
    folder("05 Admin decision", [
        req("Admin approves the application", "POST", "/api/los/admin/applications/{{applicationId}}/approve",
            auth="adminToken", body={"note": "Approved by the Postman suite"}, tests=[
                status(200),
                "pm.test('application is approved', () => pm.expect(pm.response.json().data.status).to.eql('APPROVED'));",
            ]),
        req("Approving twice is rejected", "POST", "/api/los/admin/applications/{{applicationId}}/approve",
            auth="adminToken", body={}, tests=[
                "pm.test('second decision is refused with 409', () => pm.response.to.have.status(409));",
            ]),
    ]),
    folder("06 Repayment", [
        req("Repayment schedule", "GET", "/api/los/applications/{{applicationId}}/repayments", tests=[
            status(200),
            "const r = pm.response.json().data;",
            "const paise = (n) => Math.round(n * 100);",
            "pm.test('one instalment per month of tenure', () => pm.expect(r.schedule).to.have.lengthOf(12));",
            "pm.test('principal adds up to the loan amount', () =>",
            "  pm.expect(r.schedule.reduce((s, i) => s + paise(i.principal), 0)).to.eql(paise(120000)));",
            "pm.test('balances chain from instalment to instalment', () => {",
            "  r.schedule.forEach((i, n) => {",
            "    if (n > 0) pm.expect(paise(i.openingBalance)).to.eql(paise(r.schedule[n - 1].closingBalance));",
            "  });",
            "  pm.expect(paise(r.schedule[r.schedule.length - 1].closingBalance)).to.eql(0);",
            "});",
            "pm.test('nothing is paid yet', () => pm.expect(r.transactions).to.have.lengthOf(0));",
        ]),
        req("Paying out of order is rejected", "POST", "/api/los/applications/{{applicationId}}/repayments",
            body={"installmentNo": 2}, headers={"Idempotency-Key": "{{$guid}}"},
            tests=error("INSTALLMENT_OUT_OF_ORDER", 409)),
        req("Pay instalment 1", "POST", "/api/los/applications/{{applicationId}}/repayments",
            body={"installmentNo": 1}, headers={"Idempotency-Key": "{{repaymentKey}}"},
            pre=["pm.collectionVariables.set('repaymentKey', 'newman-' + Date.now() + '-' + Math.random().toString(36).slice(2));"],
            tests=[
                status(201),
                "const t = pm.response.json().data.transaction;",
                "pm.test('transaction recorded for instalment 1', () => pm.expect(t.installmentNo).to.eql(1));",
                "pm.collectionVariables.set('transactionId', t.id);",
            ]),
        req("Repeat with the same idempotency key", "POST", "/api/los/applications/{{applicationId}}/repayments",
            body={"installmentNo": 1}, headers={"Idempotency-Key": "{{repaymentKey}}"},
            tests=[
                "pm.test('replayed with 200, not processed again', () => pm.response.to.have.status(200));",
                "pm.test('Idempotent-Replayed header is set', () => pm.expect(pm.response.headers.get('Idempotent-Replayed')).to.eql('true'));",
                "pm.test('same transaction is returned', () => {",
                "  const d = pm.response.json().data;",
                "  pm.expect(d.replayed).to.be.true;",
                "  pm.expect(d.transaction.id).to.eql(pm.collectionVariables.get('transactionId'));",
                "});",
            ]),
        req("Paying an instalment twice is rejected", "POST", "/api/los/applications/{{applicationId}}/repayments",
            body={"installmentNo": 1}, headers={"Idempotency-Key": "{{$guid}}"},
            tests=error("INSTALLMENT_ALREADY_PAID", 409)),
        req("Unknown instalment is rejected", "POST", "/api/los/applications/{{applicationId}}/repayments",
            body={"installmentNo": 99}, headers={"Idempotency-Key": "{{$guid}}"},
            tests=error("INSTALLMENT_NOT_FOUND", 404)),
        req("Exactly one transaction exists", "GET", "/api/los/applications/{{applicationId}}/repayments", tests=[
            status(200),
            "const r = pm.response.json().data;",
            "pm.test('no duplicate transaction was created', () => pm.expect(r.transactions).to.have.lengthOf(1));",
            "pm.test('summary shows one paid instalment and 2 next', () => {",
            "  pm.expect(r.summary.paidInstallments).to.eql(1);",
            "  pm.expect(r.summary.nextDue.installmentNo).to.eql(2);",
            "});",
        ]),
    ]),
    folder("07 QA platform and data validation", [
        req("Admin permissions", "GET", "/api/qa/me", auth="adminToken", tests=[
            status(200),
            "pm.test('admin can manage settings and users', () => {",
            "  const p = pm.response.json().data.permissions;",
            "  pm.expect(p).to.include.members(['settings:manage', 'users:manage', 'testcases:review']);",
            "});",
        ]),
        req("Report summary", "GET", "/api/qa/reports/summary", auth="adminToken", tests=[
            status(200),
            "pm.test('summary has numeric totals', () => {",
            "  const s = pm.response.json().data;",
            "  pm.expect(s.testCases.total).to.be.a('number');",
            "  pm.expect(s.executions.total).to.be.a('number');",
            "  pm.expect(s.defects.total).to.be.a('number');",
            "});",
        ]),
        req("Database integrity checks", "GET", "/api/qa/db-integrity", auth="adminToken", tests=[
            status(200),
            "const r = pm.response.json().data;",
            "r.checks.forEach((c) => pm.test(`integrity: ${c.title}`, () => pm.expect(c.violationCount, JSON.stringify(c.sample)).to.eql(0)));",
        ]),
    ]),
]

collection = {
    "info": {
        "_postman_id": str(uuid.uuid5(NS, "collection")),
        "name": "FinTest Loan API",
        "description": (
            "Functional API tests for the FinTest Lending demo system (fictional data only). "
            "Run in order. Requires the environment variables baseUrl, adminEmail and adminPassword; "
            "adminPassword is never stored in exported files and must be supplied at run time."
        ),
        "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    "item": items,
    "variable": [
        {"key": k, "value": ""}
        for k in (
            "applicantEmail", "applicantPassword", "applicantPhone", "applicantToken",
            "intruderEmail", "intruderPassword", "intruderToken", "adminToken",
            "applicationId", "repaymentKey", "transactionId",
        )
    ],
}

(HERE / "FinTest_Loan_API_Collection.json").write_text(json.dumps(collection, indent=2) + "\n")


def env(name, base):
    return {
        "id": str(uuid.uuid5(NS, name)),
        "name": name,
        "values": [
            {"key": "baseUrl", "value": base, "type": "default", "enabled": True},
            {"key": "adminEmail", "value": "neha.kapoor@fintest.test", "type": "default", "enabled": True},
            {"key": "adminPassword", "value": "", "type": "secret", "enabled": True},
        ],
        "_postman_variable_scope": "environment",
    }


(HERE / "environments" / "FinTest_Dev.postman_environment.json").write_text(
    json.dumps(env("FinTest Dev", "http://localhost:4000"), indent=2) + "\n")
(HERE / "environments" / "FinTest_Test.postman_environment.json").write_text(
    json.dumps(env("FinTest Test (CI)", "http://127.0.0.1:4000"), indent=2) + "\n")
print("collection written:", sum(len(f["item"]) for f in items), "requests")
