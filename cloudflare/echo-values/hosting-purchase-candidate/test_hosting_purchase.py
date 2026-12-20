import ast
import copy
import json
from pathlib import Path
import unittest

from hosting_purchase import APL, CHECKOUT_BUTTON, CHECKOUT_DOCUMENT, handle

NOW = 1797623000
SKILL = 'amzn1.ask.skill.synthetic'
PRODUCT = 'amzn1.adg.product.synthetic'
CONFIG = {
    'hosting_subscriptions_enabled': True, 'hosting_product_id': PRODUCT,
    'registration_secret': 'test-only-secret'.ljust(40, '-'),
    'stage': 'development', 'package_id': 'SolarAccountImageBuild1211',
}


def utterance(intent='SolarHostingBuyIntent'):
    return {'request': {'type': 'IntentRequest', 'locale': 'de-DE', 'intent': {'name': intent},
                        'timestamp': '2026-12-19T00:00:00Z'},
            'context': {'System': {
                'application': {'applicationId': SKILL},
                'user': {'userId': 'amzn1.ask.account.synthetic', 'accessToken': 'a' * 64},
                'apiEndpoint': 'https://api.eu.amazonalexa.com', 'apiAccessToken': 'fixture-api-token'}}}


class HostingPurchaseTest(unittest.TestCase):
    def handle(self, event, status=None, config=CONFIG, now=NOW):
        self.calls = []

        def send(call, profile):
            self.calls.append(call)
            if isinstance(status, Exception):
                raise status
            return status or {'plan': 'hosted', 'entitled': False}

        return handle(event, SKILL, lambda _=None: config, send, timestamp=lambda: now)

    def test_explicit_purchase_uses_amazon_and_closes_session(self):
        response = self.handle(utterance())['response']
        self.assertTrue(response['shouldEndSession'])
        directive = response['directives'][0]
        self.assertEqual(directive['name'], 'Buy')
        self.assertEqual(directive['payload']['InSkillProduct']['productId'], PRODUCT)
        self.assertEqual(self.calls[0][0], 'hosting')

    def test_existing_free_and_self_hosted_never_buy(self):
        for plan in ('existing', 'self_hosted'):
            with self.subTest(plan=plan):
                response = self.handle(utterance(), {'plan':plan})['response']
                self.assertNotIn('directives', response)
        self.assertNotIn('directives',
                         self.handle(utterance(), {'plan':'hosted','entitled':True})['response'])

    def test_only_dedicated_speech_uses_purchase_handler(self):
        for kind in ('LaunchRequest','Alexa.Presentation.APL.UserEvent','Alexa.DataStore.PackageManager.UsagesInstalled'):
            event = utterance()
            event['request']['type'] = kind
            self.assertIsNone(self.handle(event))
            self.assertFalse(self.calls)
        self.assertIsNone(self.handle(utterance('AMAZON.CancelIntent')))
        self.assertIsNone(self.handle(utterance(), config=None))
        self.assertFalse(self.calls)

    def test_cancel_and_refund_use_amazon_cancel_with_no_generic_interception(self):
        for action in ('SolarHostingCancelIntent','SolarHostingRefundIntent'):
            response = self.handle(utterance(action))['response']
            self.assertEqual(response['directives'][0]['name'], 'Cancel')
            self.assertFalse(self.calls)

    def test_callback_needs_valid_correlation_and_amazon_lookup(self):
        event = utterance()
        directive = self.handle(event)['response']['directives'][0]
        callback = copy.deepcopy(event)
        callback['request'].update(type='Connections.Response', name='Buy', token=directive['token'],
                                   status={'code':'200'}, payload={'productId':PRODUCT,'purchaseResult':'ACCEPTED'})
        result = self.handle(callback, {'plan':'hosted','entitled':False})['response']
        self.assertIn('derzeit kein Hosting-Abo', result['outputSpeech']['text'])
        self.assertEqual(len(self.calls), 1)
        self.assertIsNone(self.handle(callback, now=NOW+901))
        self.assertFalse(self.calls)
        callback['context']['System']['user']['userId'] += '-other'
        self.assertIsNone(self.handle(callback))
        self.assertFalse(self.calls)
        callback['context'] = event['context']
        callback['request']['payload']['purchaseResult']='PENDING_PURCHASE'
        self.assertIn('prüft den Kauf noch', self.handle(callback)['response']['outputSpeech']['text'])
        self.assertFalse(self.calls)

    def test_english_purchase_is_explicitly_enabled_and_passes_locale(self):
        event = utterance()
        event['request']['locale'] = 'en-GB'
        disabled = self.handle(event)['response']
        self.assertIn('not available yet', disabled['outputSpeech']['text'])
        self.assertFalse(self.calls)
        config = {**CONFIG, 'hosting_english_enabled': True}
        directive = self.handle(event, config=config)['response']['directives'][0]
        self.assertEqual(directive['name'], 'Buy')
        self.assertEqual(self.calls[0][1]['locale'], 'en-GB')
        callback = copy.deepcopy(event)
        callback['request'].update(type='Connections.Response', name='Buy', token=directive['token'],
                                   status={'code':'200'}, payload={'productId':PRODUCT,'purchaseResult':'ACCEPTED'})
        result = self.handle(callback, {'plan':'hosted','entitled':True}, config=config)['response']
        self.assertIn('subscription is active', result['outputSpeech']['text'])
        callback['request']['locale'] = 'de-DE'
        self.assertIsNone(self.handle(callback, config=config))
        self.assertFalse(self.calls)

    def test_english_existing_and_self_hosted_users_are_not_prompted_to_buy(self):
        event = utterance()
        event['request']['locale'] = 'en-GB'
        config = {**CONFIG, 'hosting_english_enabled': True}
        for plan, expected in [('existing', 'Hosting stays free'), ('self_hosted', 'your own server')]:
            response = self.handle(event, {'plan':plan}, config=config)['response']
            self.assertIn(expected, response['outputSpeech']['text'])
            self.assertNotIn('directives', response)
        for intent in ('SolarHostingCancelIntent', 'SolarHostingRefundIntent'):
            event['request']['intent']['name'] = intent
            self.assertEqual(self.handle(event, config=config)['response']['directives'][0]['name'], 'Cancel')

    def test_unavailable_payment_api_has_no_checkout(self):
        result = self.handle(utterance(), OSError('synthetic unavailable'))['response']
        self.assertNotIn('directives', result)
        self.assertIn('nicht abrufbar', result['outputSpeech']['text'])

    def test_only_eligible_launch_on_screen_renders_offer_without_checkout(self):
        event = utterance()
        event['request']['type'] = 'LaunchRequest'
        event['context']['System']['device'] = {'supportedInterfaces': {APL: {}}}
        response = self.handle(event)['response']
        self.assertNotIn('outputSpeech', response)
        self.assertNotIn('reprompt', response)
        (directive,) = response['directives']
        self.assertEqual(directive['type'], APL + '.RenderDocument')
        self.assertEqual(directive['token'], CHECKOUT_DOCUMENT)
        self.assertIn(CHECKOUT_BUTTON, json.dumps(directive['document']))
        self.assertIsNone(self.calls[0][1]['operation'])
        for state in ({'plan': 'existing'}, {'plan': 'self_hosted'},
                      {'plan': 'hosted', 'entitled': True}, OSError('unavailable')):
            with self.subTest(state=state):
                self.assertIsNone(self.handle(event, state))
        del event['context']['System']['user']['accessToken']
        self.assertIsNone(self.handle(event))
        self.assertFalse(self.calls)

    def test_only_checkout_screen_button_starts_existing_purchase_flow(self):
        event = utterance()
        event['request'].update(type=APL + '.UserEvent', arguments=[CHECKOUT_BUTTON],
                                token=CHECKOUT_DOCUMENT,
                                source={'id': CHECKOUT_BUTTON, 'type': 'TouchWrapper',
                                        'handler': 'Press'})
        response = self.handle(event)['response']
        self.assertEqual(response['directives'][0]['name'], 'Buy')
        self.assertEqual(self.calls[0][1]['operation'], 'activate')
        for state in ({'plan': 'existing'}, {'plan': 'self_hosted'},
                      {'plan': 'hosted', 'entitled': True}):
            with self.subTest(state=state):
                self.assertNotIn('directives', self.handle(event, state)['response'])
        for key, wrong in [('arguments', ['timer']), ('source', {'id': 'other'}),
                           ('presentationUri', 'widget')]:
            with self.subTest(key=key):
                altered = copy.deepcopy(event)
                altered['request'][key] = wrong
                self.assertIsNone(self.handle(altered))
                self.assertFalse(self.calls)
        event['request']['token'] = 'other'
        self.assertIsNone(self.handle(event))
        self.assertFalse(self.calls)


if __name__ == '__main__':
    unittest.main()
