import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { OpenRouterSettings } from '../../domain/valueObjects/settings/OpenRouterSettings';
import { ResendSettings } from '../../domain/valueObjects/settings/ResendSettings';
import { MailgunSettings } from '../../domain/valueObjects/settings/MailgunSettings';
import { parseIntegrationSettings } from '../../domain/valueObjects/settings/parseIntegrationSettings';
import { IntegrationType } from '../../domain/valueObjects/IntegrationType';

describe('OpenRouterSettings', () => {
  it('defaultModel is optional', () => {
    assert.equal(OpenRouterSettings.parse('{}').defaultModel, undefined);
  });

  it('parses a given defaultModel', () => {
    assert.equal(OpenRouterSettings.parse('{"defaultModel":"openai/gpt-4o-mini"}').defaultModel, 'openai/gpt-4o-mini');
  });

  it('rejects non-object JSON', () => {
    assert.throws(() => OpenRouterSettings.parse('[]'), /must be a JSON object/);
  });
});

describe('ResendSettings', () => {
  it('requires fromEmail', () => {
    assert.throws(() => ResendSettings.parse('{}'), /"fromEmail" is required/);
  });

  it('parses fromEmail with an optional fromName', () => {
    const settings = ResendSettings.parse('{"fromEmail":"hello@x.com","fromName":"X Co"}');
    assert.equal(settings.fromEmail, 'hello@x.com');
    assert.equal(settings.fromName, 'X Co');
  });
});

describe('MailgunSettings', () => {
  it('requires domain, region and fromEmail', () => {
    assert.throws(() => MailgunSettings.parse('{}'), /"domain" is required/);
    assert.throws(() => MailgunSettings.parse('{"domain":"mg.x.com"}'), /"region" must be one of/);
    assert.throws(() => MailgunSettings.parse('{"domain":"mg.x.com","region":"us"}'), /"fromEmail" is required/);
  });

  it('rejects a region outside us/eu', () => {
    assert.throws(
      () => MailgunSettings.parse('{"domain":"mg.x.com","region":"ap","fromEmail":"a@b.com"}'),
      /"region" must be one of/,
    );
  });

  it('parses a complete config', () => {
    const settings = MailgunSettings.parse('{"domain":"mg.x.com","region":"eu","fromEmail":"a@b.com","fromName":"X"}');
    assert.equal(settings.domain, 'mg.x.com');
    assert.equal(settings.region, 'eu');
    assert.equal(settings.fromEmail, 'a@b.com');
    assert.equal(settings.fromName, 'X');
  });
});

describe('parseIntegrationSettings', () => {
  it('dispatches to the parser matching the type', () => {
    assert.ok(parseIntegrationSettings(IntegrationType.create('OpenRouter'), '{}') instanceof OpenRouterSettings);
    assert.ok(parseIntegrationSettings(IntegrationType.create('Resend'), '{"fromEmail":"a@b.com"}') instanceof ResendSettings);
    assert.ok(parseIntegrationSettings(
      IntegrationType.create('Mailgun'),
      '{"domain":"mg.x.com","region":"us","fromEmail":"a@b.com"}',
    ) instanceof MailgunSettings);
  });
});

describe('IntegrationType', () => {
  it('maps each type to its kind', () => {
    assert.equal(IntegrationType.create('OpenRouter').kind(), 'llm');
    assert.equal(IntegrationType.create('Resend').kind(), 'email');
    assert.equal(IntegrationType.create('Mailgun').kind(), 'email');
  });

  it('forKind returns only the types satisfying that kind', () => {
    assert.deepEqual(IntegrationType.forKind('llm'), ['OpenRouter']);
    assert.deepEqual(IntegrationType.forKind('email'), ['Resend', 'Mailgun']);
  });

  it('rejects an unknown type', () => {
    assert.throws(() => IntegrationType.create('Sendgrid'), /Invalid integration type/);
  });
});
