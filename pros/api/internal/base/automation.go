package base

import (
	"encoding/json"
	"fmt"
)

// AutomationRule 存在数据表 settings.automations 里。
// 当 whenField 等于 equals 时，把 setField 写成 setValue。只跑一轮，避免自己触发自己。
type AutomationRule struct {
	WhenField string `json:"whenField"`
	Equals    string `json:"equals"`
	SetField  string `json:"setField"`
	SetValue  string `json:"setValue"`
	Webhook   string `json:"webhook,omitempty"`
}

func applyAutomations(settings []byte, data map[string]any) int {
	if len(settings) == 0 || data == nil {
		return 0
	}
	var bag struct {
		Automations []AutomationRule `json:"automations"`
	}
	if err := json.Unmarshal(settings, &bag); err != nil {
		return 0
	}
	applied := 0
	for _, rule := range bag.Automations {
		if rule.WhenField == "" || rule.SetField == "" || rule.SetField == rule.WhenField {
			continue
		}
		if fmt.Sprint(data[rule.WhenField]) != rule.Equals {
			continue
		}
		if fmt.Sprint(data[rule.SetField]) == rule.SetValue {
			continue
		}
		data[rule.SetField] = rule.SetValue
		applied++
	}
	return applied
}
