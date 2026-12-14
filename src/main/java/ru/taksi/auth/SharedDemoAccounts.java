package ru.taksi.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import ru.taksi.config.TaksiProperties;

/**
 * Общие учётки демо-стенда: демо-водители и демо-администратор с паролями, известными всем (кнопки входа
 * в один клик, scripts/demo.sh). Смена пароля одной из них ломает вход всем остальным, поэтому при
 * taksi.auth.demo-accounts-locked=true (включено в application-demo.yml) она запрещена. В бою свойство выключено.
 */
@Component
public class SharedDemoAccounts {

    private final boolean locked;
    private final String adminPhone;

    public SharedDemoAccounts(@Value("${taksi.auth.demo-accounts-locked:false}") boolean locked, TaksiProperties properties) {
        this.locked = locked;
        this.adminPhone = properties.auth().adminPhone();
    }

    public boolean isShared(String login) {
        return locked && (DemoDriverAccounts.PHONES.containsValue(login) || login.equals(adminPhone));
    }
}
