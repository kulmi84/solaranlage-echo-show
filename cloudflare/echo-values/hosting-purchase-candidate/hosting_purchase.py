"""Explicit Amazon in-skill purchase flows for the local hosted-tariff candidate."""
import hashlib
import hmac
import re
import time

HOSTING_INTENTS = {
    'SolarHostingBuyIntent': 'Buy',
    'SolarHostingCancelIntent': 'Cancel',
    'SolarHostingRefundIntent': 'Cancel',
    'SolarHostingStatusIntent': 'Status',
}
PRODUCT_ID = re.compile(r'amzn1\.adg\.product\.[a-zA-Z0-9._-]{1,150}')
ACCESS = re.compile(r'[a-f0-9]{64}')
APL = 'Alexa.Presentation.APL'
CHECKOUT_DOCUMENT = 'solar-hosting-checkout'
CHECKOUT_BUTTON = 'solar-hosting-checkout-button'
MESSAGES = {
    'de-DE': {
        'unavailable': 'Der Abo-Status ist gerade nicht abrufbar. Bitte versuche es später erneut.',
        'unlinked': 'Verbinde zuerst deine Solaranlage in der Alexa-App.',
        'existing': 'Dein bestehender Haushalt bleibt auch bei einer neuen Verknüpfung kostenlos.',
        'self_hosted': 'Deine Solaranlage nutzt einen eigenen Server. Dafür brauchst du kein Hosting-Abo.',
        'entitled': 'Dein Hosting-Abo ist für diese Solaranlage aktiv.',
        'not_entitled': 'Für diese Solaranlage ist derzeit kein Hosting-Abo freigeschaltet.',
        'declined': 'Der Vorgang wurde abgebrochen.',
        'pending': 'Amazon prüft den Kauf noch. Die Freischaltung folgt nach bestätigter Kaufberechtigung.',
        'cancelled': 'Amazon hat den Vorgang bearbeitet. ',
    },
    'en-GB': {
        'unavailable': 'I cannot check the subscription right now. Please try again later.',
        'unlinked': 'First link your solar installation in the Alexa app.',
        'existing': 'Hosting stays free for your existing household, even if you link your account again.',
        'self_hosted': 'Your solar installation uses your own server. You do not need a hosting subscription.',
        'entitled': 'Your hosting subscription is active for this solar installation.',
        'not_entitled': 'There is no active hosting subscription for this solar installation.',
        'declined': 'The request was cancelled.',
        'pending': 'Amazon is still checking the purchase. Access will start once the purchase is confirmed.',
        'cancelled': 'Amazon has processed your request. ',
    },
}


def speech(text):
    return {'version': '1.0', 'response': {
        'outputSpeech': {'type': 'PlainText', 'text': text}, 'shouldEndSession': True}}


def correlation(action, user, product, secret, issued, locale='de-DE'):
    payload = f'solar-hosting:v1:{action}:{user}:{product}:{issued}'
    if locale != 'de-DE':
        payload += f':{locale}'
    payload = payload.encode()
    return f'{issued}.' + hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()


def status_call(event, config, sender, *, operation=None):
    system = event.get('context', {}).get('System', {})
    user = system.get('user', {})
    access = user.get('accessToken')
    session = event.get('session', {}).get('user', {})
    if not access and session.get('userId') == user.get('userId'):
        access = session.get('accessToken')
    if not isinstance(access, str) or not ACCESS.fullmatch(access):
        return {'plan': 'unlinked'}
    return sender(('hosting', {
        'stage': config['stage'], 'packageId': config['package_id'],
        'userId': user.get('userId'), 'occurredAt': event['request'].get('timestamp'),
        'amazonOrigin': system.get('apiEndpoint'), 'amazonToken': system.get('apiAccessToken'),
        'locale': event['request']['locale'],
        'operation': operation,
    }, access), config)


def describe(status, messages):
    if status['plan'] in ('unlinked', 'existing', 'self_hosted'):
        return messages[status['plan']]
    return messages['entitled' if status.get('entitled') is True else 'not_entitled']


def checkout_screen():
    return {'version': '1.0', 'response': {'directives': [{
        'type': APL + '.RenderDocument',
        'token': CHECKOUT_DOCUMENT,
        'document': {
            'type': 'APL', 'version': '1.4',
            'mainTemplate': {'items': [{
                'type': 'ScrollView', 'width': '100vw', 'height': '100vh',
                'item': {'type': 'Container', 'width': '100%', 'paddingLeft': '8vw',
                         'paddingRight': '8vw', 'paddingTop': '8vh', 'paddingBottom': '8vh',
                         'items': [
                             {'type': 'Text', 'text': 'Cloudflare-Hosting', 'fontSize': '34dp'},
                             {'type': 'Text', 'text': '0,99 € pro Monat und Haushalt',
                              'fontSize': '24dp', 'spacing': '12dp'},
                             {'type': 'Text', 'text': 'Amazon zeigt dir das Angebot zur Bestätigung.',
                              'fontSize': '20dp', 'spacing': '12dp'},
                             {'type': 'TouchWrapper', 'id': CHECKOUT_BUTTON, 'spacing': '20dp',
                              'accessibilityLabel': 'Hosting-Abo buchen',
                              'onPress': {'type': 'SendEvent', 'arguments': [CHECKOUT_BUTTON]},
                              'item': {'type': 'Frame', 'backgroundColor': '#0073AB',
                                       'borderRadius': '4dp', 'item': {
                                           'type': 'Container', 'padding': '16dp', 'item': {
                                               'type': 'Text', 'text': 'Hosting-Abo buchen',
                                               'color': '#FFFFFF', 'fontSize': '24dp',
                                           },
                                       }}},
                         ]},
            }]},
        },
    }]}}


def handle(event, skill_id, config_reader, sender, *, timestamp=time.time):
    request = event.get('request', {})
    kind = request.get('type')
    intent = (request.get('intent') or {}).get('name')
    action = HOSTING_INTENTS.get(intent) if kind == 'IntentRequest' else None
    context = event.get('context', {})
    system = context.get('System', {})
    locale = request.get('locale')
    offer = (kind == 'LaunchRequest' and locale == 'de-DE'
             and APL in system.get('device', {}).get('supportedInterfaces', {}))
    source = request.get('source') or {}
    checkout_tap = (kind == APL + '.UserEvent' and locale == 'de-DE'
                    and request.get('arguments') == [CHECKOUT_BUTTON]
                    and request.get('token') == CHECKOUT_DOCUMENT
                    and source.get('id') == CHECKOUT_BUTTON
                    and source.get('type') == 'TouchWrapper'
                    and source.get('handler') == 'Press')
    if checkout_tap:
        action = 'Buy'
    callback = kind == 'Connections.Response' and request.get('name') in ('Buy', 'Cancel')
    if not action and not callback and not offer:
        return None

    user_id = system.get('user', {}).get('userId')
    if (system.get('application', {}).get('applicationId') != skill_id or
            not isinstance(user_id, str) or not user_id.startswith('amzn1.ask.account.') or
            locale not in MESSAGES or request.get('presentationUri')):
        return None
    messages = MESSAGES[locale]
    try:
        config = config_reader('store_values') or config_reader()
        if not config or config.get('hosting_subscriptions_enabled') is not True:
            return None
        if locale == 'en-GB' and config.get('hosting_english_enabled') is not True:
            return speech('English hosting purchases are not available yet.')
        product = config.get('hosting_product_id', '')
        secret = config.get('registration_secret', '')
        if not PRODUCT_ID.fullmatch(product) or len(secret) < 32:
            return None if offer else speech(messages['unavailable'])

        if offer:
            status = status_call(event, config, sender)
            if status.get('plan') == 'hosted' and status.get('entitled') is False:
                return checkout_screen()
            return None

        now = int(timestamp())
        if callback:
            action = request['name']
            payload = request.get('payload') or {}
            token = request.get('token') or ''
            if payload.get('productId') != product or not re.fullmatch(r'\d{10}\.[0-9a-f]{64}', token):
                return None
            issued = int(token.partition('.')[0])
            purposes = ('Buy',) if action == 'Buy' else ('cancel', 'refund')
            operation = next((purpose for purpose in purposes if hmac.compare_digest(
                token, correlation(purpose, user_id, product, secret, issued, locale))), None)
            if operation is None or not now - 900 <= issued <= now + 30:
                return None
            if str((request.get('status') or {}).get('code')) != '200':
                return speech(messages['unavailable'])
            result = payload.get('purchaseResult')
            if result == 'DECLINED':
                return speech(messages['declined'])
            if result == 'PENDING_PURCHASE':
                return speech(messages['pending'])
            if result not in ('ACCEPTED', 'ALREADY_PURCHASED'):
                return speech(messages['unavailable'])
            status = status_call(event, config, sender, operation=operation)
            if action == 'Cancel':
                return speech(messages['cancelled'] + describe(status, messages))
            return speech(describe(status, messages))

        if action in ('Buy', 'Status'):
            status = status_call(event, config, sender, operation='activate' if action == 'Buy' else None)
            if action == 'Status' or status['plan'] != 'hosted' or status.get('entitled') is True:
                return speech(describe(status, messages))
        purpose = ('refund' if intent == 'SolarHostingRefundIntent' else 'cancel') if action == 'Cancel' else action
        # Amazon handles confirmation, identity, billing and cancellation.
        return {'version': '1.0', 'response': {'shouldEndSession': True, 'directives': [{
            'type': 'Connections.SendRequest', 'name': action,
            'payload': {'InSkillProduct': {'productId': product}},
            'token': correlation(purpose, user_id, product, secret, now, locale),
        }]}}
    except (OSError, ValueError, TypeError, KeyError):
        return None if offer else speech(messages['unavailable'])
